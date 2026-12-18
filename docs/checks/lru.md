# LRU with three frames

For `workloads/paging_p1.txt`, keep the resident pages in order from
oldest use to newest. On a hit, move the page to the right. On a miss
with all three frames occupied, remove the leftmost page and append the
new one. The vertical bars divide the 22 references into groups for counting.

```text
Page    7 0 1 2 0 3 | 0 4 2 3 0 | 3 0 3 2 1 | 2 0 1 7 0 1
Result  F F F F H F | H F F F F | H H H H F | H F H F H H
Order       2,0,3  |     2,3,0 |     3,2,1 |       7,0,1   (end of group)
```

For example, immediately before the first reference to 3, the last use
order is 1,2,0. Page 1 leaves because 0 was just touched. The four groups
give 5 + 4 + 1 + 2 = **12 faults**.

```sh
./ossim workloads/paging_p1.txt --frames 3 --replace lru
```
