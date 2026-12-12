/** "14h31" para hoje; "ontem 14h31" etc. para os demais dias. */
export function noticeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const hm = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
    .format(date)
    .replace(':', 'h');
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return hm;
  const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }).format(date);
  return `${day} ${hm}`;
}
