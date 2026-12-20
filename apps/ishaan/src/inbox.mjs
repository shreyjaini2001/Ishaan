/** Groups already-authorized inbox projections. This helper never grants visibility. */
export function groupInterestPings(pings, selectedCandidateId, candidateNames = {}) {
  const groups = new Map();
  for (const ping of pings) {
    const ids = [ping.fromCandidateId, ping.toCandidateId].sort();
    const key = JSON.stringify(ids);
    let group = groups.get(key);
    if (!group) {
      group = { key, candidateIds: ids, names: {}, pings: [] };
      groups.set(key, group);
    }
    group.names[ping.fromCandidateId] = candidateNames[ping.fromCandidateId] || ping.fromCandidateName || ping.fromCandidateId;
    group.names[ping.toCandidateId] = candidateNames[ping.toCandidateId] || ping.toCandidateName || ping.toCandidateId;
    group.pings.push(ping);
  }
  return [...groups.values()].map((group) => {
    group.pings.sort((a, b) => timestamp(a.createdAt) - timestamp(b.createdAt) || String(a.id).localeCompare(String(b.id)));
    const represented = group.candidateIds.includes(selectedCandidateId) ? selectedCandidateId : null;
    const primaryId = represented ? group.candidateIds.find((id) => id !== represented) : group.candidateIds[0];
    const secondaryId = represented || group.candidateIds[1];
    return {
      ...group,
      primaryId,
      secondaryId,
      primaryName: group.names[primaryId],
      secondaryName: group.names[secondaryId],
      representedCandidateId: represented,
      latestAt: timestamp(group.pings[group.pings.length - 1].createdAt),
    };
  }).sort((a, b) => b.latestAt - a.latestAt || a.key.localeCompare(b.key));
}

function timestamp(value) {
  const parsed = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function pingDirection(ping, representedCandidateId) {
  if (ping.fromCandidateId === representedCandidateId) return "outgoing";
  if (ping.toCandidateId === representedCandidateId) return "incoming";
  return "exchange";
}
