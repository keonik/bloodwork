#!/usr/bin/env python3
"""measure.py N CMD...: median wall ms and peak resident memory of CMD's whole process tree."""
import statistics, subprocess, sys, time

def tree_rss(root):
    rows = [l.split() for l in subprocess.check_output(['ps', '-axo', 'pid=,ppid=,rss=']).decode().splitlines()]
    kids, rss = {}, {}
    for pid, ppid, r in rows:
        kids.setdefault(int(ppid), []).append(int(pid))
        rss[int(pid)] = int(r)
    total, todo = 0, [root]
    while todo:
        p = todo.pop()
        total += rss.get(p, 0)
        todo += kids.get(p, [])
    return total

n, cmd = int(sys.argv[1]), sys.argv[2:]
walls, peaks = [], []
# Timing and memory are separate runs: sampling with ps would slow what it times.
for _ in range(n):
    t = time.perf_counter()
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
    walls.append((time.perf_counter() - t) * 1000)
for _ in range(min(n, 3)):
    p = subprocess.Popen(cmd, stdout=subprocess.DEVNULL)
    peak = 0
    while p.poll() is None:
        peak = max(peak, tree_rss(p.pid))
    peaks.append(peak / 1024)
print(f'wall median {statistics.median(walls):.0f} ms (min {min(walls):.0f}, max {max(walls):.0f}, n={n}); peak RSS {statistics.median(peaks):.0f} MB')
