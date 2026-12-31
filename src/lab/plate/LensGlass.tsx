import { useId, type KeyboardEvent, type ReactElement } from 'react';
import { OUT_IS, isOut } from '../bands/bands.js';
import type { GaugeId } from '../bands/gauges.js';
import type { Picture, PlacedLeader, PlacedVessel } from '../lenses/picture.js';
import { PICTURE } from './shot.js';

/** Enter and the space bar do what a tap does. */
const pressed =
  (act: () => void) =>
  (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    act();
  };

function Vessel({ vessel, scale, isBare, onGo }: { vessel: PlacedVessel; scale: number; isBare: boolean; onGo: () => void }): ReactElement {
  const clip = useId();
  const { id, x, y, radius: r, value, unit, name, severity, fill, ticks, nameBox } = vessel;
  const surface = fill === null ? null : y + r - 2 * r * fill;
  const across = (level: number): number => Math.sqrt(Math.max(9, r * r - (level - y) ** 2));
  return (
    <g className="vessel" role="button" tabIndex={0} onClick={onGo} onKeyDown={pressed(onGo)} aria-label={`${name}, ${value} ${unit}${isOut(severity) ? `, ${OUT_IS[severity]}` : ''}`} data-vessel={vessel.id} data-severity={severity ?? undefined}>
      <clipPath id={clip}>
        <circle cx={x} cy={y} r={r - 2.5} />
      </clipPath>
      <circle cx={x} cy={y} r={r + 2.5} fill="#fff" fillOpacity=".55" />
      <circle className="glass" cx={x} cy={y} r={r} />
      {surface !== null && <path className="stock" clipPath={`url(#${clip})`} d={`M${x - r} ${surface}q${r / 4} -3 ${r / 2} 0t${r / 2} 0t${r / 2} 0t${r / 2} 0V${y + r}H${x - r}z`} />}
      {ticks.map((tick) => {
        const level = y + r - 2 * r * tick;
        return <path key={tick} className="tick" d={`M${x + across(level) - 7} ${level}h11`} />;
      })}
      <text className="value" x={x} y={y + (isBare ? 6 * scale : unit ? 2.5 : 6)} textAnchor="middle" style={{ fontSize: (value.length > 5 ? 14 : r > 28 * scale ? 18 : 16) * scale }}>
        {value}
      </text>
      {isBare && id === 'light' && (
        <text className="unit" x={x} y={y + 19 * scale} textAnchor="middle" style={{ fontSize: 11 * scale }}>
          {unit}
        </text>
      )}
      {!isBare && (
        <>
          <text className="unit" x={x} y={y + 15} textAnchor="middle">
            {unit}
          </text>
          <rect className="name" x={nameBox.x} y={nameBox.y} width={nameBox.width} height={nameBox.height} rx={nameBox.height / 2} />
          {isOut(severity) && (
            <g transform={`translate(${nameBox.x + 12} ${nameBox.y + nameBox.height / 2})`}>
              <circle r="4.2" fill="none" stroke="#fff" strokeWidth="1.5" />
              {severity === 'alert' ? <circle r="4.2" fill="#fff" /> : <path d="M-4.2 0A4.2 4.2 0 0 0 4.2 0z" fill="#fff" />}
            </g>
          )}
          <text className="name" x={x + (isOut(severity) ? 8 : 0)} y={nameBox.y + 13.5} textAnchor="middle">
            {name}
          </text>
        </>
      )}
    </g>
  );
}

function Named({ leader: { title, line, isWrong, box }, onGo }: { leader: PlacedLeader; onGo: () => void }): ReactElement {
  return (
    <g className="leader" data-wrong={isWrong || undefined} role="button" tabIndex={0} aria-label={`${title}, ${line}`} onClick={onGo} onKeyDown={pressed(onGo)}>
      <rect {...box} rx="8" />
      <text className="title" x={box.x + 9} y={box.y + 16.5}>
        {title}
      </text>
      <text className="line" x={box.x + 9} y={box.y + 31}>
        {line}
      </text>
    </g>
  );
}

/** What of a lens holds still over the tank: its vessels, the labels on its leaders and the words on its ribbons. The ribbons themselves run beneath, painted with the tank. */
export function LensGlass({ picture, name, isBare = false, scale = 1, onVessel, onLeader }: { picture: Picture; name: string; isBare?: boolean; scale?: number; onVessel: (gauge: GaugeId) => void; onLeader: (leader: PlacedLeader) => void }): ReactElement {
  const { vessels, leaders, labels, ribbons, told } = picture;
  return (
    <>
      <svg className="lens-glass" data-bare={isBare || undefined} {...PICTURE} role="group" aria-label={`${name}, on the tank`}>
        {vessels.map((vessel) => (
          <Vessel key={vessel.id} {...{ vessel, scale, isBare }} onGo={() => onVessel(vessel.id)} />
        ))}
        {leaders.map((leader) => (
          <Named key={leader.id} leader={leader} onGo={() => onLeader(leader)} />
        ))}
        {labels.map(({ of, text, tone, box }) => (
          <g key={of} className="amount" data-tone={tone} data-of={of}>
            <rect {...box} rx={box.height / 2} />
            <text x={box.x + box.width / 2} y={box.y + 14.5} textAnchor="middle">
              {text}
            </text>
          </g>
        ))}
      </svg>
      <ul className="spoken" aria-label="What flows">
        {ribbons.map(({ id, says }) => (
          <li key={id} data-flow={id}>
            {says}
          </li>
        ))}
        {told.map((says) => (
          <li key={says}>{says}</li>
        ))}
      </ul>
    </>
  );
}
