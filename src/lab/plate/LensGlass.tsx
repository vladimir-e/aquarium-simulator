import { useId, type ReactElement } from 'react';
import type { Picture, PlacedVessel } from '../lenses/picture.js';
import { PICTURE } from './shot.js';

const SAYS = { watch: ', out of the safe range', alert: ', dangerous' } as const;

function Vessel({ vessel }: { vessel: PlacedVessel }): ReactElement {
  const clip = useId();
  const { x, y, radius: r, value, unit, name, severity, fill, ticks, nameBox } = vessel;
  const isOut = severity === 'watch' || severity === 'alert';
  const surface = fill === null ? null : y + r - 2 * r * fill;
  const across = (level: number): number => Math.sqrt(Math.max(9, r * r - (level - y) ** 2));
  return (
    <g className="vessel" role="img" aria-label={`${name}, ${value} ${unit}${isOut ? SAYS[severity] : ''}`} data-vessel={vessel.id} data-severity={severity ?? undefined}>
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
      <text className="value" x={x} y={y + (unit ? 2.5 : 6)} textAnchor="middle" fontSize={value.length > 5 ? 14 : r > 28 ? 18 : 16}>
        {value}
      </text>
      <text className="unit" x={x} y={y + 15} textAnchor="middle">
        {unit}
      </text>
      <rect className="name" x={nameBox.x} y={nameBox.y} width={nameBox.width} height={nameBox.height} rx={nameBox.height / 2} />
      {isOut && (
        <g transform={`translate(${nameBox.x + 12} ${nameBox.y + nameBox.height / 2})`}>
          <circle r="4.2" fill="none" stroke="#fff" strokeWidth="1.5" />
          {severity === 'alert' ? <circle r="4.2" fill="#fff" /> : <path d="M-4.2 0A4.2 4.2 0 0 0 4.2 0z" fill="#fff" />}
        </g>
      )}
      <text className="name" x={x + (isOut ? 8 : 0)} y={nameBox.y + 13.5} textAnchor="middle">
        {name}
      </text>
    </g>
  );
}

/** What of a lens holds still over the tank: its vessels, the labels on its leaders and the words on its ribbons. The ribbons themselves run beneath, painted with the tank. */
export function LensGlass({ picture, name }: { picture: Picture; name: string }): ReactElement {
  const { vessels, leaders, labels, ribbons, told } = picture;
  return (
    <>
      <svg className="lens-glass" {...PICTURE} role="group" aria-label={`${name}, on the tank`}>
        {vessels.map((vessel) => (
          <Vessel key={vessel.id} vessel={vessel} />
        ))}
        {leaders.map(({ id, title, line, isWrong, box }) => (
          <g key={id} className="leader" data-wrong={isWrong || undefined}>
            <rect {...box} rx="8" />
            <text className="title" x={box.x + 9} y={box.y + 16.5}>
              {title}
            </text>
            <text className="line" x={box.x + 9} y={box.y + 31}>
              {line}
            </text>
          </g>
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
