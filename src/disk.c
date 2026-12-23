/*
 * disk.c: one disk, one head, one request served at a time.
 *
 * FCFS is given; SSTF, SCAN and C-LOOK are below (DECISION.md D-11):
 *   SSTF    the request nearest to the head.
 *   SCAN    keep going in the current direction, go to the edge of the
 *           disk, then turn around. Tell disk_kick() about the trip to the
 *           edge with via[] (see disk.h) so it is counted.
 *   C-LOOK  serve requests in the current direction up to the last one,
 *           then jump to the lowest request and go on.
 * Each one is a pick() function over the pending requests.
 * workloads/disk_textbook.txt with --head and --direction gives the
 * textbook numbers.
 */
#include <stdlib.h>
#include <string.h>
#include "disk.h"
#include "event.h"
#include "kernel.h"
#include "mem.h"

disk_sched_t *disk_sched = NULL;
long disk_total_movement = 0, disk_served = 0, disk_wait_total = 0;

static dreq_t pending[MAX_DISK_REQ];
static int    npending = 0;
static dreq_t active;
static tick_t active_started;
static bool   busy = false;
static int    head = 0;
static int    direction = +1;

/* FCFS */
static void fcfs_init(void) {}
static int  fcfs_pick(const dreq_t *p, int n, int h, int *dir, int via[2])
{
    (void)p; (void)n; (void)h; (void)dir; (void)via;
    return 0;                                   /* the oldest request */
}
static disk_sched_t ds_fcfs = { "fcfs", fcfs_init, fcfs_pick };

/* SSTF: the request nearest to the head. On equal distance the older one
 * (lower index) wins. A far request can starve while near ones keep
 * coming (Sec. 11.2.2). */
static void sstf_init(void) {}
static int  sstf_pick(const dreq_t *p, int n, int h, int *dir, int via[2])
{
    (void)dir; (void)via;
    int best = 0;
    for (int i = 1; i < n; i++)
        if (abs(p[i].cylinder - h) < abs(p[best].cylinder - h)) best = i;
    return best;
}
static disk_sched_t ds_sstf = { "sstf", sstf_init, sstf_pick };

/* The nearest request at h or beyond it in direction dir (+1 up, -1 down),
 * or -1 if there is none. On equal distance the older one wins. */
static int nearest_ahead(const dreq_t *p, int n, int h, int dir)
{
    int best = -1;
    for (int i = 0; i < n; i++) {
        int d = (p[i].cylinder - h) * dir;
        if (d < 0) continue;
        if (best < 0 || d < (p[best].cylinder - h) * dir) best = i;
    }
    return best;
}

/* SCAN: go on in the current direction. When nothing is left that way,
 * go to the edge of the disk (via[0]), turn around and take the nearest
 * request on the other side. Every request is then behind the head, so
 * the second nearest_ahead() always finds one. */
static void scan_init(void) {}
static int  scan_pick(const dreq_t *p, int n, int h, int *dir, int via[2])
{
    int i = nearest_ahead(p, n, h, *dir);
    if (i >= 0) return i;
    int edge = *dir > 0 ? cfg.cylinders - 1 : 0;
    if (h != edge) via[0] = edge;
    *dir = -*dir;
    return nearest_ahead(p, n, h, *dir);
}
static disk_sched_t ds_scan = { "scan", scan_init, scan_pick };

/* C-LOOK: serve requests in the current direction up to the last one,
 * then jump straight to the request farthest the other way (the lowest
 * going up, the highest going down) and go on in the same direction. The
 * jump counts as head movement, as in the textbook. */
static void clook_init(void) {}
static int  clook_pick(const dreq_t *p, int n, int h, int *dir, int via[2])
{
    (void)via;
    int i = nearest_ahead(p, n, h, *dir);
    if (i >= 0) return i;
    int far = 0;
    for (int k = 1; k < n; k++)
        if ((p[k].cylinder - p[far].cylinder) * *dir < 0) far = k;
    return far;
}
static disk_sched_t ds_clook = { "clook", clook_init, clook_pick };

static disk_sched_t *all[] = { &ds_fcfs, &ds_sstf, &ds_scan, &ds_clook };

void disk_select_sched(const char *name)
{
    for (size_t i = 0; i < sizeof(all) / sizeof(all[0]); i++)
        if (strcmp(all[i]->name, name) == 0) { disk_sched = all[i]; disk_sched->init(); return; }
    die("unknown disk scheduler '%s' (fcfs, sstf, scan, clook)", name);
}

void disk_init(void)
{
    if (cfg.cylinders <= 0) die("--cylinders must be positive");
    if (cfg.head < 0 || cfg.head >= cfg.cylinders)
        die("--head must be in 0..%d", cfg.cylinders - 1);
    if (cfg.seek_speed <= 0) die("--seek-speed must be positive");
    if (cfg.seek_cost < 0 || cfg.transfer_cost < 0) die("disk costs must be >= 0");
    npending = 0; busy = false; head = cfg.head; direction = cfg.direction;
}

int  disk_head(void)    { return head; }
int  disk_pending(void) { return npending; }
bool disk_busy(void)    { return busy; }

/* If the disk is free, take the next request, move the head and add the
 * event for when it will be done. */
void disk_kick(void)
{
    if (busy || npending == 0) return;
    int via[2] = { -1, -1 };
    int i = disk_sched->pick(pending, npending, head, &direction, via);
    if (i < 0 || i >= npending) die("disk scheduler returned bad index %d", i);
    active = pending[i];
    for (int j = i; j < npending - 1; j++) pending[j] = pending[j + 1];
    npending--;

    long move = 0;
    int  at = head;
    for (int k = 0; k < 2; k++) {
        if (via[k] < 0) continue;
        if (via[k] >= cfg.cylinders) die("disk scheduler: via cylinder %d out of range", via[k]);
        move += labs((long)via[k] - at);
        at = via[k];
    }
    move += labs((long)active.cylinder - at);
    disk_total_movement += move;
    active_started = now;
    head = active.cylinder;
    busy = true;
    tick_t service = (move * cfg.seek_cost + cfg.seek_speed - 1) / cfg.seek_speed
                     + cfg.transfer_cost;
    if (service < 1) service = 1;
    trace("DISK start %s P%d cyl %d (move %ld, done at t=%ld)",
          active.type == DR_PAGEIN ? "page-in" : "file-io",
          active.pid, active.cylinder, move, now + service);
    event_push(now + service, EV_DISK_DONE, active.pid);
}

void disk_submit(dreq_t r)
{
    if (npending >= MAX_DISK_REQ) die("disk queue overflow");
    if (r.cylinder < 0 || r.cylinder >= cfg.cylinders)
        die("P%d: cylinder %d out of range 0..%d", r.pid, r.cylinder, cfg.cylinders - 1);
    r.submitted = now;
    pending[npending++] = r;
    pcb_t *p = proc_by_pid(r.pid);
    if (p) p->disk_requests++;
    trace("DISK submit %s P%d cyl %d (queue %d)",
          r.type == DR_PAGEIN ? "page-in" : "file-io", r.pid, r.cylinder, npending);
}

void disk_on_complete(void)
{
    if (!busy) die("EV_DISK_DONE while the disk is idle");
    busy = false;
    disk_served++;
    disk_wait_total += active_started - active.submitted;
    pcb_t *p = proc_by_pid(active.pid);
    if (!p) die("disk completion for unknown pid %d", active.pid);

    if (active.type == DR_PAGEIN) {
        mem_install(active.frame);
        kernel_make_ready(p);              /* it will retry the same reference */
    } else {
        kernel_advance(p);                 /* the `disk C` op is done */
    }
    /* The kernel starts the next request with disk_kick() after all events
     * of this tick, so requests that arrive now also have a chance. */
}
