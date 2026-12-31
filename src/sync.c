/*
 * sync.c: semaphores, resources and deadlock detection.
 */
#include <string.h>
#include "sync.h"
#include "kernel.h"

ksem_t     sems[MAX_SEMS];
int        nsems = 0;
resource_t resources[MAX_RES];
int        nres = 0;

ksem_t *sem_find(const char *name)
{
    for (int i = 0; i < nsems; i++) if (strcmp(sems[i].name, name) == 0) return &sems[i];
    return NULL;
}

ksem_t *sem_create(const char *name, int init)
{
    if (sem_find(name)) die("semaphore '%s' defined twice", name);
    if (nsems >= MAX_SEMS) die("too many semaphores");
    ksem_t *s = &sems[nsems++];
    strncpy(s->name, name, MAX_NAME - 1);
    s->value = init;
    q_init(&s->waiters);
    return s;
}

resource_t *res_find(const char *name)
{
    for (int i = 0; i < nres; i++) if (strcmp(resources[i].name, name) == 0) return &resources[i];
    return NULL;
}

resource_t *res_create(const char *name, int total)
{
    if (res_find(name)) die("resource '%s' defined twice", name);
    if (nres >= MAX_RES) die("too many resources");
    resource_t *r = &resources[nres++];
    memset(r, 0, sizeof(*r));
    strncpy(r->name, name, MAX_NAME - 1);
    r->total = r->available = total;
    q_init(&r->waiters);
    return r;
}

/* wait(S): if S > 0, take one and go on. Otherwise block in S's list. */
bool sync_wait(pcb_t *p, ksem_t *s)
{
    if (s->value > 0) {
        s->value--;
        trace("P%d wait(%s) -> %d", p->pid, s->name, s->value);
        return true;
    }
    trace("P%d wait(%s) blocks", p->pid, s->name);
    q_push(&s->waiters, p);
    proc_set_state(p, P_WAITING, W_SEM);
    return false;
}

/* signal(S): wake the first waiter, or S++ if nobody waits. */
void sync_signal(pcb_t *p, ksem_t *s)
{
    pcb_t *w = q_pop(&s->waiters);
    if (w) {
        trace("P%d signal(%s) wakes P%d", p->pid, s->name, w->pid);
        kernel_advance(w);                /* w goes past its `wait` op */
    } else {
        s->value++;
        trace("P%d signal(%s) -> %d", p->pid, s->name, s->value);
    }
}

/* Tick of each process's last block on a resource, for avg_detect_delay. */
static tick_t res_blocked_at[MAX_PROCS + 1];

bool res_acquire(pcb_t *p, resource_t *r, int n)
{
    if (n > r->total) die("P%d requests %d of '%s' but only %d exist", p->pid, n, r->name, r->total);
    if (r->available >= n && q_empty(&r->waiters)) {   /* no overtaking the waiters */
        r->available -= n;
        r->allocated[p->pid] += n;
        trace("P%d acquire(%s,%d) -> available %d", p->pid, r->name, n, r->available);
        return true;
    }
    r->requested[p->pid] = n;
    res_blocked_at[p->pid] = now;
    q_push(&r->waiters, p);
    proc_set_state(p, P_WAITING, W_RES);
    trace("P%d acquire(%s,%d) blocks (available %d)", p->pid, r->name, n, r->available);
    return false;
}

void res_release(pcb_t *p, resource_t *r, int n)
{
    if (r->allocated[p->pid] < n)
        die("P%d releases %d of '%s' but holds %d", p->pid, n, r->name, r->allocated[p->pid]);
    r->allocated[p->pid] -= n;
    r->available += n;
    trace("P%d release(%s,%d) -> available %d", p->pid, r->name, n, r->available);

    res_grant_waiters(r);
}

void res_grant_waiters(resource_t *r)
{
    /* Give the instances to the waiters in FIFO order while they fit. */
    while (!q_empty(&r->waiters)) {
        pcb_t *w = q_peek(&r->waiters);
        int need = r->requested[w->pid];
        if (need > r->available) break;
        q_pop(&r->waiters);
        r->available -= need;
        r->allocated[w->pid] += need;
        r->requested[w->pid] = 0;
        trace("P%d granted %d of '%s'", w->pid, need, r->name);
        kernel_advance(w);
    }
}


/* Simulate completions on a snapshot. Only a queue's first outstanding
 * request may use Work. Once it fits, the hypothetical process returns
 * the grant plus everything it already held, a net gain of Allocation.
 * Semaphore waits are outside this resource-only model. */
static void return_allocation(int pid, int work[])
{
    for (int r = 0; r < nres; r++) work[r] += resources[r].allocated[pid];
}

/* Fill stuck[] (by pid) with the deadlocked processes. Returns true if
 * there are any. */
static bool find_deadlock(bool stuck[MAX_PROCS + 1])
{
    int work[MAX_RES], head[MAX_RES] = {0};
    bool holds[MAX_PROCS + 1] = {false};
    for (int r = 0; r < nres; r++) {
        work[r] = resources[r].available;
        for (int i = 0; i < nprocs; i++) {
            int pid = procs[i].pid;
            if (resources[r].allocated[pid] > 0) holds[pid] = true;
        }
    }
    for (int i = 0; i < nprocs; i++)
        if (procs[i].wait_reason != W_RES)
            return_allocation(procs[i].pid, work);

    bool progress;
    do {
        progress = false;
        for (int r = 0; r < nres; r++) {
            resource_t *res = &resources[r];
            pcb_t *p;
            while ((p = q_at(&res->waiters, head[r])) != NULL) {
                if (res->requested[p->pid] > work[r]) break;
                return_allocation(p->pid, work);
                head[r]++;
                progress = true;
            }
        }
    } while (progress);

    /* Report stuck holders and FIFO predecessors obstructing those holders.
     * A trailing waiter with no allocation cannot obstruct anyone holding
     * resources and is only a bystander. */
    bool any = false;
    memset(stuck, 0, (MAX_PROCS + 1) * sizeof(bool));
    for (int r = 0; r < nres; r++) {
        queue_t *q = &resources[r].waiters;
        bool blocks_holder = false;
        for (int j = q_size(q) - 1; j >= head[r]; j--) {
            int pid = q_at(q, j)->pid;
            if (holds[pid]) blocks_holder = true;
            if (blocks_holder) { stuck[pid] = true; any = true; }
        }
    }
    return any;
}

static void print_deadlock(const bool stuck[])
{
    printf("DEADLOCK t=%ld pids:", now);
    for (int i = 0; i < nprocs; i++)
        if (stuck[procs[i].pid]) printf(" %d", procs[i].pid);
    printf("\n");
}

/* Theme 8: victim selection. The key is smaller for a better victim, and
 * on equal keys the lower pid wins (procs[] is in pid order).
 *   min-work  the least cpu_time, so the least work is lost
 *   max-held  the most resource instances held, so the most is freed */
static long victim_key(const pcb_t *p)
{
    if (strcmp(cfg.recover_name, "min-work") == 0) return p->cpu_time;
    long held = 0;
    for (int r = 0; r < nres; r++) held += resources[r].allocated[p->pid];
    return -held;
}

static pcb_t *choose_victim(const bool stuck[])
{
    pcb_t *best = NULL;
    for (int i = 0; i < nprocs; i++)
        if (stuck[procs[i].pid] && (!best || victim_key(&procs[i]) < victim_key(best)))
            best = &procs[i];
    return best;
}

int  dl_found = 0, dl_kills = 0;
long dl_lost_work = 0, dl_delay_total = 0;

void deadlock_check(void)
{
    static bool reported[MAX_PROCS + 1];
    bool stuck[MAX_PROCS + 1];
    bool any = find_deadlock(stuck);

    if (!cfg.recover_name) {                 /* report only, each set once */
        if (memcmp(reported, stuck, sizeof(stuck)) == 0) return;
        memcpy(reported, stuck, sizeof(stuck));
        if (any) print_deadlock(stuck);
        return;
    }
    if (!any) return;

    /* The deadlock formed when the last of its processes blocked. */
    tick_t formed = 0;
    for (int i = 0; i < nprocs; i++)
        if (stuck[procs[i].pid] && res_blocked_at[procs[i].pid] > formed)
            formed = res_blocked_at[procs[i].pid];
    dl_found++;
    dl_delay_total += now - formed;

    /* Kill one victim at a time. kernel_abort() frees what it held and
     * wakes the waiters that now fit, so detect again after each kill.
     * Every stuck process waits in a resource queue (W_RES), as
     * kernel_abort() requires. */
    while (any) {
        print_deadlock(stuck);
        pcb_t *v = choose_victim(stuck);
        printf("RECOVER t=%ld kill P%d (%s) policy=%s cpu=%ld\n",
               now, v->pid, v->name, cfg.recover_name, v->cpu_time);
        dl_kills++;
        dl_lost_work += v->cpu_time;
        kernel_abort(v);
        if (cfg.rerun) kernel_restart(v);
        any = find_deadlock(stuck);
    }
}
