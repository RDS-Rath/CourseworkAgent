export function decisionQuestion(reply: string, autonomous: boolean): string | undefined {
  if (autonomous) return undefined;
  return /^DECISION:\s*(\S[^\r\n]*)$/im.exec(reply)?.[1]?.trim().slice(0, 500);
}
