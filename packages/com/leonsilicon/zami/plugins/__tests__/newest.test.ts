// The newest messages across rooms, and how few rooms are read for them.
import { expect, test } from "vite-plus/test";
import { newestOf } from "#newest";

function rooms(contents: number[][], limit: number) {
  const read: number[] = [];
  const items = newestOf(
    contents.map((times, index) => ({ times, index })),
    limit,
    {
      newest: ({ times }) => Math.max(0, ...times),
      read: ({ times, index }) => {
        read.push(index);
        return times;
      },
      time: (item) => item,
    },
  );
  return { items, read };
}

test("the newest of every room, newest first", () => {
  expect(rooms([[1, 5, 9], [], [2, 8], [7]], 4).items).toEqual([9, 8, 7, 5]);
  expect(rooms([[1], [2]], 10).items).toEqual([2, 1]);
  expect(rooms([], 10).items).toEqual([]);
});

test("rooms with nothing new enough aren't read", () => {
  expect(rooms([[1, 2], [90, 91, 92], [3], [80]], 3)).toEqual({ items: [92, 91, 90], read: [1] });
  // Two rooms fill the three: the third one's newest is older than all of them.
  expect(rooms([[1, 2], [90, 92], [91], [80]], 3).read).toEqual([1, 2]);
  expect(rooms([[1, 2], [90, 92], [80], [70]], 3).read).toEqual([1, 2]);
  expect(rooms([[1, 2], [90, 92], [60]], 4)).toEqual({ items: [92, 90, 60, 2], read: [1, 2, 0] });
});
