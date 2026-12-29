/** True when a key press belongs to a text field, so the C camera key must leave it alone. */
export function isTypingTarget(t: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (!t) return false;
  const tag = (t.tagName ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

/** Whether a keydown should change the camera: plain C, first press only (auto-repeat ignored), no modifiers, not typing. */
export function isCameraKey(e: { code: string; repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; target: unknown }): boolean {
  return e.code === 'KeyC' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target as { tagName?: string; isContentEditable?: boolean } | null);
}
