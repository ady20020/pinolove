/** Turn a multiline curl into one line for pasting into Terminal. */
export function squishCurlForTerminal(curl: string): string {
  return curl
    .replace(/\\\r?\n/g, ' ')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
