import type { ConversationEvent, ConversationPage } from "@shared/protocol";

export function reconcilePage(list: ConversationEvent[], epoch: string, page: ConversationPage, older: boolean) {
  const first = list[0]?.seq;
  const last = list.at(-1)?.seq;
  if ((epoch && epoch !== page.epoch) || (list.length && (page.first > first || page.last < last!))) {
    return "reset";
  }
  const incoming = page.rows.filter(row => !list.length || (older ? row.seq < first : row.seq > last!));
  const start = list.length ? older ? first - incoming.length : last! + 1 : page.last - incoming.length + 1;
  if (incoming.some((row, i) => row.seq !== start + i || row.seq < page.first || row.seq > page.last) ||
      (!incoming.length && (older ? first > page.first : (last ?? 0) < page.last))) return "gap";
  return incoming;
}

export function atBottom(element: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= 2;
}
