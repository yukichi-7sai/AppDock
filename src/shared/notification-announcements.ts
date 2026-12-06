/** Keep all currently presented IDs and a bounded history of recently hidden IDs.
 * The history covers temporary disappearance (such as pause/resume), not notification storage. */
const recentlyHiddenLimit = 256;

export class NotificationAnnouncements {
  private sessionId?: string;
  private revision = -1;
  private active = new Set<string>();
  private recent = new Set<string>();

  accept<T extends { id: string }>(snapshot: {
    sessionId: string;
    revision: number;
    items: readonly T[];
  }): T[] | undefined {
    if (snapshot.sessionId !== this.sessionId) {
      this.sessionId = snapshot.sessionId;
      this.revision = -1;
      this.active.clear();
      this.recent.clear();
    }
    if (snapshot.revision < this.revision) return undefined;
    this.revision = snapshot.revision;
    const current = new Set(snapshot.items.map((item) => item.id));
    const fresh = snapshot.items.filter(
      (item) => !this.active.has(item.id) && !this.recent.has(item.id),
    );
    for (const id of this.active) {
      if (!current.has(id)) this.recent.add(id);
    }
    for (const id of current) this.recent.delete(id);
    while (this.recent.size > recentlyHiddenLimit)
      this.recent.delete(this.recent.values().next().value!);
    this.active = current;
    return fresh;
  }
}
