/**
 * First `max` UTF-16 units of `text`, without a dangling high surrogate.
 * A split surrogate pair makes the provider reject the JSON body (400), so
 * every cut of prompt text goes through here.
 */
export function cutCodePoints(text: string, max: number): string {
  if (max >= text.length) return text;
  const head = text.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}
