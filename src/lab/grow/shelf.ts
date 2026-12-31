import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pid } from 'node:process';

/**
 * The folder of tanks grown from the sources as they now stand, grown if there
 * is none. They are grown out of sight, and put in their place only where the
 * sources still are what they were when it began: a file changed meanwhile has
 * them grown over.
 */
export async function shelved(shelf: string, stamp: () => string, growInto: (folder: string) => Promise<void>): Promise<string> {
  for (;;) {
    const now = stamp();
    const folder = join(shelf, now);
    if (existsSync(folder)) return folder;
    const part = `${folder}.${pid}`;
    rmSync(part, { recursive: true, force: true });
    mkdirSync(part, { recursive: true });
    await growInto(part);
    if (stamp() === now) {
      try {
        renameSync(part, folder);
      } catch (error) {
        if (!existsSync(folder)) throw error;
      }
    }
    rmSync(part, { recursive: true, force: true });
  }
}
