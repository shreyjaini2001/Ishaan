import { visiblePings } from "./domain.mjs";

/** Fictional demo only. Connected notifications are authorized by the service. */
export function demoNotifications(state, accountId = state.activeAccountId) {
  const reads = state.notificationReads?.[accountId] ?? [];
  const events = [];
  for (const ping of visiblePings(state, accountId)) {
    const common = {
      pingId: ping.id,
      fromCandidateId: ping.fromCandidateId, toCandidateId: ping.toCandidateId,
      fromCandidateName: ping.fromCandidateName, toCandidateName: ping.toCandidateName,
    };
    if (ping.senderId !== accountId) events.push({
      ...common, id: `interest:${ping.id}`, type: "interest", createdAt: ping.createdAt,
      actorName: ping.senderName, actorRelation: ping.relation,
      actorRelationDetails: ping.relationDetails ?? "", actorCandidateName: ping.fromCandidateName,
    });
    const response = state.responses?.find((row) => row.pingId === ping.id);
    if (response && response.actorId !== accountId) {
      const isRecipient = response.actorId === ping.recipientId;
      events.push({
        ...common,
        id: `response:${ping.id}:${response.createdAt}:${response.actorId}:${response.response}`,
        type: "response", response: response.response, createdAt: response.createdAt,
        actorName: isRecipient ? ping.recipientName : ping.toCandidateName,
        actorRelation: isRecipient ? ping.recipientRelation : "self",
        actorRelationDetails: isRecipient ? ping.recipientRelationDetails ?? "" : "",
        actorCandidateName: ping.toCandidateName,
      });
    }
    for (const message of state.shortReplies ?? []) {
      if (message.pingId !== ping.id || message.senderId === accountId) continue;
      events.push({
        ...common, id: `message:${message.id}`, type: "message", createdAt: message.createdAt,
        actorName: message.senderName, actorRelation: message.relation,
        actorRelationDetails: message.relationDetails ?? "", actorCandidateName: message.fromCandidateName,
      });
    }
  }
  const items = events.map((event) => ({ ...event, read: reads.includes(event.id) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return { items, total: items.length, unreadCount: items.filter((event) => !event.read).length };
}

export function markDemoNotificationRead(state, id) {
  const accountId = state.activeAccountId;
  if (!demoNotifications(state, accountId).items.some((event) => event.id === id))
    throw new Error("permission");
  const reads = state.notificationReads ?? {};
  return { ...state, notificationReads: {
    ...reads, [accountId]: [...new Set([...(reads[accountId] ?? []), id])],
  } };
}
