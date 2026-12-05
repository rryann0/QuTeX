// What the note under a block with errors says: TeX's own message for each
// error (people search for those words), the command TeX didn't know when
// that was the error, and the line in the file.

import { CircleAlert } from 'lucide-react';
import type { TexError } from '../compile/log.ts';
import { culprit } from '../compile/log.ts';

export function describe(e: TexError): string {
  const what = culprit(e);
  const message = e.message.replace(/\.$/, '');
  return what ? `${message}: ${what}` : message;
}

export function ErrorNote({ errors }: { errors: TexError[] }) {
  return (
    <>
      {errors.map((e, i) => (
        <div className="err-line" key={i}>
          <CircleAlert size={14} aria-hidden className="err-icon" />
          <span className="err-msg">{describe(e)}</span>
          {e.line !== null && <span className="err-at">line {e.line}</span>}
        </div>
      ))}
    </>
  );
}
