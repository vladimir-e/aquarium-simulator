/**
 * Calibration CLI entry point.
 *
 * Stateful command dispatcher: loads the session from `.simstate/current.json`
 * (or creates one with `sim new`), runs the requested subcommand against the
 * engine, persists the updated session, and prints the result.
 */

import {
  applyAction,
  faultText,
  isRinseWater,
  COLONY_SPECIES,
  isColonySpecies,
  LITERS_PER_GALLON,
  type Action,
  type ActionResult,
  type ColonySpecies,
  type SimulationState,
} from '../simulation/index.js';
import { dayOf } from '../keeper/index.js';
import { presetOf } from '../presets/authoring.js';
import { emptyTank, openPreset } from '../presets/index.js';
import {
  loadSession,
  saveSession,
  createSession,
  changeSession,
  carrySession,
  type Session,
} from './session.js';
import { invokedDirectly } from './entry.js';
import { parseDuration } from './duration.js';
import { renderObserve, renderTrace } from './format.js';
import { runSmoke } from './smoke.js';
import { faultLines } from './scenarios/run.js';
import { SCENARIO_FLAGS, scenariosCommand } from './scenarios/command.js';

function parseFlags(args: string[]): { flags: Record<string, string>; rest: string[] } {
  const flags: Record<string, string> = {};
  const rest: string[] = [];
  for (const arg of args) {
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        flags[arg.slice(2)] = 'true';
      }
    } else {
      rest.push(arg);
    }
  }
  return { flags, rest };
}

/** A preset's tank as it was grown, or its kit set up new and empty, which a tank of any other size can only be. */
export function startingTank(
  presetId: string,
  { capacity, empty = false }: { capacity?: number; empty?: boolean } = {}
): SimulationState {
  const preset = presetOf(presetId);
  if (!empty && capacity === undefined) return openPreset(preset.id).state;
  return emptyTank({ ...preset, tank: { ...preset.tank, tankCapacity: capacity ?? preset.tank.tankCapacity } });
}

/** The engine's own mistakes, told beside what was asked for and never in place of it. */
const tellFaults = (lines: readonly string[]): void => lines.forEach((line) => void process.stderr.write(`Fault: ${line}\n`));

function applyAndRecord(session: Session, action: Action): Pick<ActionResult, 'message' | 'outcome'> & { session: Session } {
  const result = applyAction(session.state, action);
  tellFaults(result.faults.map(faultText));
  return { session: changeSession(session, result), message: result.message, outcome: result.outcome };
}

/** One action done to the saved tank. A refusal throws, so a script driving it stops there. */
function carryOut(session: Session, action: Action): void {
  const res = applyAndRecord(session, action);
  if (res.outcome === 'refused') throw new Error(res.message);
  saveSession(res.session);
  process.stdout.write(`${res.message}\n`);
}

const POWER: Record<string, boolean> = { on: true, true: true, off: false, false: false };

function parsePower(value: string): boolean {
  if (!Object.hasOwn(POWER, value)) throw new Error(`enabled is on or off, got "${value}".`);
  return POWER[value];
}

function parseSchedule(value: string): { startHour: number; duration: number } {
  const [, startHour, duration] = /^(\d+):(\d+(?:\.\d+)?)$/.exec(value) ?? [];
  if (startHour === undefined || duration === undefined) throw new Error(`schedule is <start hour>:<hours>, got "${value}".`);
  return { startHour: Number(startHour), duration: Number(duration) };
}

/** `setting=value` pairs. What the values may be is the action's to say. */
function parseSettings(type: string, pairs: string[]): Record<string, unknown> {
  if (pairs.length === 0) throw new Error(`${type} requires what to set, as <setting>=<value>.`);
  const settings = new Map<string, unknown>();
  for (const pair of pairs) {
    const [, name, value] = /^(\w+)=(\S+)$/.exec(pair) ?? [];
    if (name === undefined || value === undefined) throw new Error(`${type} takes <setting>=<value>, got "${pair}".`);
    if (settings.has(name)) throw new Error(`${type} takes each setting once, got ${name} again.`);
    if (name === 'enabled') settings.set(name, parsePower(value));
    else if (name === 'schedule') settings.set(name, parseSchedule(value));
    else settings.set(name, Number.isNaN(Number(value)) ? value : Number(value));
  }
  return Object.fromEntries(settings);
}

/** The words an action takes, by position: each of `names`, and nothing after them. */
function parseWords(type: string, names: string[], args: string[]): string[] {
  if (args.length !== names.length || args.includes('')) {
    throw new Error(`${type} takes ${names.map((name) => `<${name}>`).join(' ') || 'nothing'}, got "${args.join(' ')}".`);
  }
  return args;
}

/** Build an Action from `action <type> [args...]`. Throws on invalid input. */
export function buildAction(type: string, args: string[]): Action {
  switch (type) {
    case 'feed': {
      const amount = Number(args[0] ?? '1');
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('feed requires a positive amount in grams.');
      }
      return { type: 'feed', amount };
    }
    case 'topOff': {
      return { type: 'topOff' };
    }
    case 'waterChange': {
      // Accept either a fraction in (0, 1] or a percentage in (0, 100].
      // Values > 1 are interpreted as percent and divided by 100.
      let frac = Number(args[0] ?? '0.25');
      if (!Number.isFinite(frac) || frac <= 0) {
        throw new Error('waterChange requires a fraction (0–1) or percentage (0–100).');
      }
      if (frac > 1) frac = frac / 100;
      if (frac > 1) {
        throw new Error('waterChange amount must be ≤ 100% of tank volume.');
      }
      if (args.length < 2) return { type, amount: frac };
      const { tapKh, ...others } = parseSettings(type, args.slice(1));
      if (typeof tapKh !== 'number' || Object.keys(others).length > 0) {
        throw new Error('waterChange takes, beside its amount, only tapKh=<dKH>.');
      }
      return { type, amount: frac, tapKh };
    }
    case 'dose': {
      // Accept either `dose <ml>` or `dose <name> <ml>` for convenience.
      const ml = args.length > 1 ? Number(args[1]) : Number(args[0] ?? '1');
      if (!Number.isFinite(ml) || ml <= 0) {
        throw new Error('dose requires a positive ml amount.');
      }
      return { type: 'dose', amountMl: ml };
    }
    case 'doseAmmonia': {
      const ppm = Number(args[0]);
      if (!Number.isFinite(ppm) || ppm <= 0) {
        throw new Error('doseAmmonia requires a positive ppm of total ammonia.');
      }
      return { type: 'doseAmmonia', ppm };
    }
    case 'filterClean': {
      const water = args[0];
      if (!isRinseWater(water)) throw new Error('filterClean requires the water it is rinsed in: tank or tap.');
      return { type: 'filterClean', water };
    }
    case 'mediaSwap': {
      const share = Number(args[0] ?? '1');
      if (!Number.isFinite(share) || share <= 0 || share > 1) {
        throw new Error('mediaSwap requires a share of the media, above 0 and up to 1.');
      }
      return { type: 'mediaSwap', share };
    }
    case 'rootTab': {
      const count = Number(args[0] ?? '1');
      if (!Number.isInteger(count) || count < 1) {
        throw new Error('rootTab requires a whole number of tabs.');
      }
      return { type: 'rootTab', count };
    }
    case 'scrubAlgae':
      return { type: 'scrubAlgae' };
    case 'trimPlants': {
      return { type: 'trimPlants', targetSize: Number(args[0] ?? '85') };
    }
    case 'removeBodies':
      return { type: 'removeBodies' };
    case 'sellFry': {
      return { type: 'sellFry' };
    }
    case 'setDevice':
      return { type, device: args[0], settings: parseSettings(type, args.slice(1)) } as Action;
    case 'cutPower': {
      const [device, hours] = parseWords(type, ['device', 'hours'], args);
      return { type, device, hours: Number(hours) } as Action;
    }
    case 'setRoom':
    case 'setTap':
      return { type, settings: parseSettings(type, args) };
    case 'layBed': {
      const [bed] = parseWords(type, ['substrate'], args);
      return { type, bed } as Action;
    }
    case 'placeHardscape': {
      const [piece, id] = parseWords(type, ['type', 'id'], args);
      return { type, item: { type: piece, id } } as Action;
    }
    case 'liftHardscape': {
      const [id] = parseWords(type, ['id'], args);
      return { type, id };
    }
    case 'setLogLimit': {
      const [limit] = parseWords(type, ['lines|all'], args);
      return { type, limit: limit === 'all' ? null : Number(limit) };
    }
    case 'resetHardscape':
      parseWords(type, [], args);
      return { type };
    default:
      throw new Error(`Unknown action type "${type}".`);
  }
}

/** Every flag each command takes, `add` down to its target. */
const COMMAND_FLAGS: Record<string, readonly string[]> = {
  new: ['preset', 'empty', 'tank-gal', 'tank-liters', 'name'],
  'add fish': ['species', 'count', 'size'],
  'add plant': ['species', 'size'],
  'add colony': ['species', 'count'],
  remove: [],
  tick: [],
  observe: [],
  trace: ['fields', 'last', 'every'],
  action: [],
  smoke: [],
  scenarios: SCENARIO_FLAGS,
  help: [],
};

/** The command a flag is judged against: `add` reads its target as part of it. */
function flagScope(command: string, positional: string[]): string {
  return command === 'add' ? `add ${positional[0] ?? ''}`.trim() : command;
}

/**
 * A mistyped flag would otherwise build a tank nobody asked for and report
 * success — the failure an instrument for measuring must not have.
 */
export function assertKnownFlags(command: string, flags: Record<string, string>): void {
  const known = COMMAND_FLAGS[command];
  // Neither a command nor a target this CLI has: whoever dispatches it says so.
  if (known === undefined) return;

  const unknown = Object.keys(flags).filter((flag) => !known.includes(flag));
  if (unknown.length === 0) return;

  const named = unknown.map((flag) => `--${flag}`).join(', ');
  const valid =
    known.length === 0 ? 'It takes none.' : `Valid: ${known.map((flag) => `--${flag}`).join(', ')}.`;
  throw new Error(`Unknown flag${unknown.length > 1 ? 's' : ''} ${named} for "${command}". ${valid}`);
}

function printHelp(): void {
  process.stdout.write(
    [
      'sim — headless CLI for the aquarium simulator',
      '',
      'Commands:',
      '  new --preset=<id> [--empty] [--tank-gal=<n>|--tank-liters=<n>] [--name=<label>]',
      '                            (opens the preset as it was grown; --empty, or a size of',
      '                             its own, sets its kit up as a new tank with nothing in it)',
      '  add fish --species=<id> --count=<n> [--size=<%>]',
      '  add plant --species=<id> [--size=<%>]',
      '  add colony --species=<id> --count=<n>',
      '  remove fish <id>',
      '  remove colony <species> [<share>]  (all of it by default)',
      '  tick <duration>           (e.g. 5d, 48h, 1)',
      '  observe',
      '  trace --fields=<csv> [--last=<duration>] [--every=<duration>]',
      '  action <type> [args...]   (feed 2.5, waterChange 40, waterChange 40 tapKh=8, dose 1, rootTab 2,',
      '                             doseAmmonia 2, filterClean tank|tap, mediaSwap 0.5,',
      '                             topOff, scrubAlgae, trimPlants 85, sellFry, removeBodies,',
      '                             setDevice heater targetTemperature=27 wattage=200,',
      '                             setDevice light enabled=off, setDevice light schedule=10:8,',
      '                             cutPower filter 12,',
      '                             setRoom roomTemperature=18, setTap tapKh=6,',
      '                             layBed aqua_soil, placeHardscape driftwood my-wood,',
      '                             liftHardscape my-wood, resetHardscape, setLogLimit 1000|all)',
      '  smoke',
      '  scenarios [<setup>...] [--days=<n>] [--json[=<file>]] [--diff=<file>] [--trace=<day>] [--bands]',
      '      [--plant=<species>:<n>[:<size>]] [--fish=<species>:<n>|off] [--colony=<species>:<n>] [--light=<factor>]',
      '      [--gal=<n>] [--uncycled]',
      '      [--feed=<n>g|<n>%[/<period>]] [--water-change=<n>%[/<period>]] [--dose=<n>ml[/<period>]]',
      '      [--root-tab=<n>tab[/<period>]]',
      '      [--filter-clean=<period|day>:<tank|tap>] [--media-swap=<day>[:<n>%]]',
      '      [--ammonia=<day>:<n>ppm]',
      '      [--trim[=<period>]] [--scrub[=<period>]] [--top-off[=<period>]] [--net-dead[=<period>]]',
      '                            (<period> is <n>d or <n>w; overrides the keeper; =off drops a chore)',
      '                            (grown tanks run headless, readings banded G/A/R; no session)',
      '',
      'Session persists at .simstate/current.json.',
    ].join('\n') + '\n'
  );
}

function cmdNew(flags: Record<string, string>): void {
  const presetId = flags.preset ?? 'community';
  let capacity: number | undefined;
  if (flags['tank-gal']) {
    capacity = Number(flags['tank-gal']) * LITERS_PER_GALLON;
  } else if (flags['tank-liters']) {
    capacity = Number(flags['tank-liters']);
  }
  if (capacity !== undefined && (!Number.isFinite(capacity) || capacity <= 0)) {
    throw new Error('new requires a positive tank size.');
  }
  const state = startingTank(presetId, { capacity, empty: flags.empty !== undefined });
  const session = createSession(state, flags.name ?? presetOf(presetId).name);
  saveSession(session);
  process.stdout.write(
    `Created session "${session.name}" (preset: ${presetId}, ${state.tank.capacity}L, day ${dayOf(state.tick)}).\n`
  );
}

function cmdAdd(sub: string, flags: Record<string, string>): void {
  const session = loadSession();
  if (sub === 'fish') {
    const species = flags.species;
    if (!species) throw new Error('add fish requires --species=<id>.');
    const count = Number(flags.count ?? '1');
    if (!Number.isFinite(count) || count <= 0) {
      throw new Error('add fish count must be a positive integer.');
    }
    const size = flags.size !== undefined ? Number(flags.size) : undefined;
    let working = session;
    let added = 0;
    let rejection = '';
    for (let i = 0; i < count; i++) {
      const res = applyAndRecord(working, {
        type: 'addFish',
        species: species as Action extends { type: 'addFish'; species: infer S } ? S : never,
        size,
      } as Action);
      if (res.outcome !== 'done') {
        rejection = res.message;
        break;
      }
      working = res.session;
      added++;
    }
    saveSession(working);
    if (rejection) throw new Error(`Added ${added} of ${count} ${species} (stopped: ${rejection}).`);
    process.stdout.write(`Added ${added} ${species}.\n`);
    return;
  }
  if (sub === 'plant') {
    const species = flags.species;
    if (!species) throw new Error('add plant requires --species=<id>.');
    const initialSize = flags.size !== undefined ? Number(flags.size) : undefined;
    carryOut(session, {
      type: 'addPlant',
      species: species as Action extends { type: 'addPlant'; species: infer S } ? S : never,
      initialSize,
    } as Action);
    return;
  }
  if (sub === 'colony') {
    const { species, count } = flags;
    if (!isColonySpecies(species ?? '')) throw new Error(`add colony requires --species=<${COLONY_SPECIES.join('|')}>.`);
    carryOut(session, { type: 'addColony', species: species as ColonySpecies, count: Number(count ?? '1') });
    return;
  }
  throw new Error(`Unknown add target "${sub}". Expected "fish", "plant" or "colony".`);
}

function cmdRemove(sub: string, id: string | undefined, share?: string): void {
  if (!id) throw new Error(`remove ${sub} requires an id.`);
  const session = loadSession();
  if (sub === 'fish') {
    carryOut(session, { type: 'removeFish', fishId: id });
    return;
  }
  if (sub === 'plant') {
    carryOut(session, { type: 'removePlant', plantId: id });
    return;
  }
  if (sub === 'colony') {
    if (!isColonySpecies(id)) throw new Error(`remove colony requires a species: ${COLONY_SPECIES.join(', ')}.`);
    carryOut(session, { type: 'removeColony', species: id, share: Number(share ?? '1') });
    return;
  }
  throw new Error(`Unknown remove target "${sub}". Expected "fish", "plant" or "colony".`);
}

function cmdTick(duration: string | undefined): void {
  if (!duration) throw new Error('tick requires a duration (e.g. 5d, 48h, 1).');
  const count = parseDuration(duration);
  const session = loadSession();
  const { session: next, faults } = carrySession(session, count);
  saveSession(next);
  tellFaults(faultLines(faults, (tick) => `tick ${tick}`));
  process.stdout.write(
    `Advanced ${count} tick${count === 1 ? '' : 's'}. Now at tick ${next.state.tick}.\n`
  );
}

function cmdObserve(): void {
  const session = loadSession();
  process.stdout.write(renderObserve(session) + '\n');
}

function cmdTrace(flags: Record<string, string>): void {
  const session = loadSession();
  const fields = (flags.fields ?? 'temp,ph,tan,no2,no3')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  const every = flags.every ? parseDuration(flags.every) : 24;
  const last = flags.last ? parseDuration(flags.last) : undefined;
  process.stdout.write(renderTrace(session.history, { fields, every, last }) + '\n');
}

function cmdAction(type: string | undefined, args: string[]): void {
  if (!type) throw new Error('action requires a type.');
  const session = loadSession();
  carryOut(session, buildAction(type, args));
}

function cmdSmoke(): void {
  const report = runSmoke();
  process.stdout.write(report + '\n');
}

export function main(argv: string[]): void {
  const [cmd, ...rest] = argv;
  const { flags, rest: positional } = parseFlags(rest);
  if (cmd !== undefined) assertKnownFlags(flagScope(cmd, positional), flags);
  switch (cmd) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      printHelp();
      return;
    case 'new':
      cmdNew(flags);
      return;
    case 'add':
      cmdAdd(positional[0] ?? '', flags);
      return;
    case 'remove':
      cmdRemove(positional[0] ?? '', positional[1], positional[2]);
      return;
    case 'tick':
      cmdTick(positional[0]);
      return;
    case 'observe':
      cmdObserve();
      return;
    case 'trace':
      cmdTrace(flags);
      return;
    case 'action':
      cmdAction(positional[0], positional.slice(1));
      return;
    case 'smoke':
      cmdSmoke();
      return;
    case 'scenarios':
      scenariosCommand(rest);
      return;
    default:
      throw new Error(`Unknown command "${cmd}". Run "sim help" for usage.`);
  }
}

if (invokedDirectly(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  }
}
