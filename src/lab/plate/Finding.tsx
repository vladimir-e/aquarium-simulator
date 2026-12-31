import type { ReactElement } from 'react';
import type { Finding as Found } from '../lenses/finding.js';

export function Finding({ finding: { lens, severity, chip, sentence, lines } }: { finding: Found }): ReactElement {
  return (
    <section aria-label="What stands out" data-finding={severity} data-lens={lens ?? undefined}>
      <span className="verdict" data-severity={severity}>
        <i />
        {chip}
      </span>
      <h1>{sentence}</h1>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </section>
  );
}
