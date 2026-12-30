/**
 * Calibration CLI entry point.
 *
 * Stateful command dispatcher: loads the session from `.simstate/current.json`
 * (or creates one with `sim new`), runs the requested subcommand against the
 * engine, persists the updated session, and prints the result.
 */

import {
  applyAction,
  isRinseWater,
  COLONY_SPECIES,
  isColonySpecies,
  settlePassiveResources,
  type Action,
  type ColonySpecies,
  type SimulationState,
} from '../simulation/index.js';
import { runForward } from '../keeper/index.js';
import { DEFAULT_CONFIG } from '../simulation/config/index.js';
import { guildPopulation } from '../simulation/resources/index.js';
import {
  createPresetSimulation,
  PRESETS,
  getPresetById,
  type PresetDefinition,
  type PresetId,
} from '../simulation/presets.js';
import {
  loadSession,
  saveSession,
  createSession,
  type Session,
} from './session.js';
import { applyConfigSet } from './config-set.js';
import { invokedDirectly } from './entry.js';
import { parseDuration } from './duration.js';
import { appendSnapshot, snapshot } from './history.js';
import { renderObserve, renderTrace } from './format.js';
import { runSmoke } from './smoke.js';
import { SCENARIO_FLAGS, scenariosCommand } from './scenarios/command.js';
import { LITERS_PER_GALLON } from './units.js';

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

export function resolvePreset(
  presetId: PresetId,
  { capacity, seeded }: { capacity?: number; seeded: boolean }
): PresetDefinition {
  const preset = getPresetById(presetId);
  if (!preset) {
    const ids = PRESETS.map((p) => p.id).join(', ');
    throw new Error(`Unknown preset "${presetId}". Known: ${ids}`);
  }
  return {
    ...preset,
    config: capacity === undefined ? preset.config : { ...preset.config, tankCapacity: capacity },
    seed: seeded ? preset.seed : undefined,
  };
}

function advanceTicks(session: Session, count: number): Session {
  const { config } = session;
  let history = session.history;
  // Always record the starting snapshot if history is empty.
  if (history.length === 0) {
    history = appendSnapshot(history, snapshot(session.state, config));
  }
  const { state } = runForward(session.state, {
    keeper: { schedule: [] },
    config,
    untilTick: session.state.tick + count,
    observe: (next) => {
      history = appendSnapshot(history, snapshot(next, config));
    },
  });
  return { ...session, state, history };
}

/** The session at `state`, its snapshot of the same tick replaced so observe reads the change. */
function withState(session: Session, state: SimulationState): Session {
  let history = session.history;
  if (history.length > 0 && history[history.length - 1]!.tick === state.tick) {
    history = history.slice(0, -1);
  }
  return { ...session, state, history: appendSnapshot(history, snapshot(state, session.config)) };
}

function applyAndRecord(session: Session, action: Action): { session: Session; message: string } {
  const { state, message } = applyAction(session.state, action, session.config);
  return { session: withState(session, state), message };
}

/** The session with one config leaf set, its passive readings settled under the config it will run on. */
export function configureSession(session: Session, path: string, rawValue: string): Session {
  const config = applyConfigSet(session.config, path, rawValue);
  const configured = { ...session, config };
  const settled = settlePassiveResources(session.state, config.optics);
  return settled === session.state ? configured : withState(configured, settled);
}

function getByPath(obj: unknown, path: string[]): unknown {
  let cur: unknown = obj;
  for (const key of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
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
      return { type: 'waterChange', amount: frac };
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
    case 'sellFry': {
      return { type: 'sellFry' };
    }
    default:
      throw new Error(`Unknown action type "${type}".`);
  }
}

/** Every flag each command takes, `add` down to its target. */
const COMMAND_FLAGS: Record<string, readonly string[]> = {
  new: ['preset', 'tank-gal', 'tank-liters', 'name', 'no-seed'],
  'add fish': ['species', 'count', 'size'],
  'add plant': ['species', 'size'],
  'add colony': ['species', 'count'],
  remove: [],
  tick: [],
  observe: [],
  trace: ['fields', 'last', 'every'],
  config: [],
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
      '  new --preset=<id> [--tank-gal=<n>|--tank-liters=<n>] [--name=<label>]',
      '      [--no-seed]           (every preset but bare opens a month into',
      '                             its life; --no-seed starts it brand new)',
      '  add fish --species=<id> --count=<n> [--size=<%>]',
      '  add plant --species=<id> [--size=<%>]',
      '  add colony --species=<id> --count=<n>',
      '  remove fish <id>',
      '  remove colony <species> [<share>]  (all of it by default)',
      '  tick <duration>           (e.g. 5d, 48h, 1)',
      '  observe',
      '  trace --fields=<csv> [--last=<duration>] [--every=<duration>]',
      '  config get [<dotted.path>]',
      '  config set <dotted.path> <value>',
      '  action <type> [args...]   (feed 2.5, waterChange 40, dose 1, rootTab 2,',
      '                             doseAmmonia 2, filterClean tank|tap, mediaSwap 0.5,',
      '                             topOff, scrubAlgae, trimPlants 85, sellFry)',
      '  smoke',
      '  scenarios [<setup>...] [--days=<n>] [--json[=<file>]] [--diff=<file>] [--trace=<day>] [--bands]',
      '      [--plant=<species>:<n>[:<size>]] [--fish=<species>:<n>|off] [--colony=<species>:<n>] [--light=<factor>]',
      '      [--gal=<n>] [--set=<dotted.path>=<value>] [--uncycled]',
      '      [--feed=<n>g|<n>%[/<period>]] [--water-change=<n>%[/<period>]] [--dose=<n>ml[/<period>]]',
      '      [--root-tab=<n>tab[/<period>]]',
      '      [--filter-clean=<period|day>:<tank|tap>] [--media-swap=<day>[:<n>%]]',
      '      [--ammonia=<day>:<n>ppm]',
      '      [--trim[=<period>]] [--scrub[=<period>]] [--top-off[=<period>]]',
      '                            (<period> is <n>d or <n>w; overrides the keeper; =off drops a chore)',
      '                            (grown tanks run headless, readings banded G/A/R; no session)',
      '',
      'Session persists at .simstate/current.json.',
    ].join('\n') + '\n'
  );
}

function cmdNew(flags: Record<string, string>): void {
  const presetId = (flags.preset as PresetId | undefined) ?? 'planted';
  let capacity: number | undefined;
  if (flags['tank-gal']) {
    capacity = Number(flags['tank-gal']) * LITERS_PER_GALLON;
  } else if (flags['tank-liters']) {
    capacity = Number(flags['tank-liters']);
  }
  if (capacity !== undefined && (!Number.isFinite(capacity) || capacity <= 0)) {
    throw new Error('new requires a positive tank size.');
  }
  const preset = resolvePreset(presetId, { capacity, seeded: flags['no-seed'] === undefined });
  const state = createPresetSimulation(preset);
  const session = createSession(state, DEFAULT_CONFIG, flags.name ?? preset.name);
  const recorded: Session = { ...session, history: appendSnapshot(session.history, snapshot(state, session.config)) };
  saveSession(recorded);
  const biofilter = guildPopulation(state.resources, 'aob') > 0 ? 'cycled' : 'uncycled';
  process.stdout.write(
    `Created session "${recorded.name}" (preset: ${presetId}, ${state.tank.capacity}L, ${biofilter}).\n`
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
      const before = working.state.fish.length;
      const res = applyAndRecord(working, {
        type: 'addFish',
        species: species as Action extends { type: 'addFish'; species: infer S } ? S : never,
        size,
      } as Action);
      // addFish returns the state unchanged (no fish appended) when it
      // rejects — species unknown, size out of range, or the tank at its
      // physical stocking ceiling. Stop on the first rejection rather than
      // spinning no-ops and overstating the count.
      if (res.session.state.fish.length === before) {
        rejection = res.message;
        break;
      }
      working = res.session;
      added++;
    }
    saveSession(working);
    const summary =
      rejection && added < count
        ? `Added ${added} of ${count} ${species} (stopped: ${rejection}).`
        : `Added ${added} ${species}.`;
    process.stdout.write(`${summary}\n`);
    return;
  }
  if (sub === 'plant') {
    const species = flags.species;
    if (!species) throw new Error('add plant requires --species=<id>.');
    const initialSize = flags.size !== undefined ? Number(flags.size) : undefined;
    const res = applyAndRecord(session, {
      type: 'addPlant',
      species: species as Action extends { type: 'addPlant'; species: infer S } ? S : never,
      initialSize,
    } as Action);
    saveSession(res.session);
    process.stdout.write(`${res.message}\n`);
    return;
  }
  if (sub === 'colony') {
    const { species, count } = flags;
    if (!isColonySpecies(species ?? '')) throw new Error(`add colony requires --species=<${COLONY_SPECIES.join('|')}>.`);
    const res = applyAndRecord(session, { type: 'addColony', species: species as ColonySpecies, count: Number(count ?? '1') });
    saveSession(res.session);
    process.stdout.write(`${res.message}\n`);
    return;
  }
  throw new Error(`Unknown add target "${sub}". Expected "fish", "plant" or "colony".`);
}

function cmdRemove(sub: string, id: string | undefined, share?: string): void {
  if (!id) throw new Error(`remove ${sub} requires an id.`);
  const session = loadSession();
  if (sub === 'fish') {
    const res = applyAndRecord(session, { type: 'removeFish', fishId: id });
    saveSession(res.session);
    process.stdout.write(`${res.message}\n`);
    return;
  }
  if (sub === 'plant') {
    const res = applyAndRecord(session, { type: 'removePlant', plantId: id });
    saveSession(res.session);
    process.stdout.write(`${res.message}\n`);
    return;
  }
  if (sub === 'colony') {
    if (!isColonySpecies(id)) throw new Error(`remove colony requires a species: ${COLONY_SPECIES.join(', ')}.`);
    const res = applyAndRecord(session, { type: 'removeColony', species: id, share: Number(share ?? '1') });
    saveSession(res.session);
    process.stdout.write(`${res.message}\n`);
    return;
  }
  throw new Error(`Unknown remove target "${sub}". Expected "fish", "plant" or "colony".`);
}

function cmdTick(duration: string | undefined): void {
  if (!duration) throw new Error('tick requires a duration (e.g. 5d, 48h, 1).');
  const count = parseDuration(duration);
  const session = loadSession();
  const next = advanceTicks(session, count);
  saveSession(next);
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
  const fields = (flags.fields ?? 'temperature,ph,nh3_ppm,no2_ppm,no3_ppm')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  const every = flags.every ? parseDuration(flags.every) : 24;
  const last = flags.last ? parseDuration(flags.last) : undefined;
  process.stdout.write(renderTrace(session.history, { fields, every, last }) + '\n');
}

function cmdConfigGet(path: string | undefined): void {
  const session = loadSession();
  if (!path) {
    process.stdout.write(JSON.stringify(session.config, null, 2) + '\n');
    return;
  }
  const value = getByPath(session.config, path.split('.'));
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

function cmdConfigSet(path: string | undefined, rawValue: string | undefined): void {
  if (!path || rawValue === undefined) {
    throw new Error('config set requires <dotted.path> <value>.');
  }
  saveSession(configureSession(loadSession(), path, rawValue));
  process.stdout.write(`Set ${path} = ${rawValue}\n`);
}

function cmdAction(type: string | undefined, args: string[]): void {
  if (!type) throw new Error('action requires a type.');
  const session = loadSession();
  const action = buildAction(type, args);
  const res = applyAndRecord(session, action);
  saveSession(res.session);
  process.stdout.write(`${res.message}\n`);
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
    case 'config': {
      const sub = positional[0];
      if (sub === 'get') {
        cmdConfigGet(positional[1]);
        return;
      }
      if (sub === 'set') {
        cmdConfigSet(positional[1], positional.slice(2).join(' ') || undefined);
        return;
      }
      throw new Error('config requires "get" or "set".');
    }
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
