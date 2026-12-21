// The newest few of what many places hold (the messages of every room), without reading all
// of them: a place whose newest is older than everything found so far has nothing to add.

export interface Places<Place, Item> {
  /** When the newest thing in it is from (or later: a time nothing in it is after). */
  newest: (place: Place) => number;
  read: (place: Place) => Item[];
  time: (item: Item) => number;
}

/** The `limit` newest items of `places`, newest first. */
export function newestOf<Place, Item>(
  places: readonly Place[],
  limit: number,
  { newest, read, time }: Places<Place, Item>,
): Item[] {
  const inOrder = places.map((place) => ({ place, at: newest(place) })).sort((a, b) => b.at - a.at);
  let found: Item[] = [];
  for (const { place, at } of inOrder) {
    const oldest = found.length < limit ? undefined : found.at(-1);
    if (oldest !== undefined && time(oldest) >= at) break;
    found = [...found, ...read(place)].sort((a, b) => time(b) - time(a)).slice(0, limit);
  }
  return found;
}
