import type { ReactElement } from 'react';
import { isOut } from '../bands/bands.js';
import type { Finding as Found } from '../lenses/finding.js';

export function Finding({ finding: { lens, severity, chip, sentence, lines }, into, isBrief, onGo }: { finding: Found; /** What the lens it goes into is called. */ into: string; /** Its verdict and sentence alone, where it stands under something else. */ isBrief: boolean; onGo: () => void }): ReactElement {
  return (
    <section aria-label="What stands out" data-finding={severity} data-lens={lens ?? undefined}>
      <span className="verdict" data-severity={severity}>
        <i />
        {chip}
      </span>
      <h1>{sentence}</h1>
      {!isBrief && lines.map((line) => <p key={line}>{line}</p>)}
      {!isBrief && <button onClick={onGo}>{isOut(severity) ? 'Follow it back' : `Go into ${into}`}</button>}
    </section>
  );
}
