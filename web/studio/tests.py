"""Integration checks against the real simulator. Build with make first."""
from django.test import Client, TestCase
from .engine import simulate


class StudioTests(TestCase):
    def post(self, action, data, status=200):
        response = self.client.post(f"/api/{action}/", data, content_type="application/json")
        self.assertEqual(response.status_code, status, response.content[:500])
        return response.json()

    def test_dashboard_and_csrf(self):
        self.assertContains(self.client.get("/"), "ossim Studio")
        client = Client(enforce_csrf_checks=True)
        self.assertEqual(client.post("/api/run/", {}).status_code, 403)
        self.assertEqual(self.client.get("/api/run/").status_code, 405)

    def test_cpu_trace(self):
        data = {"workload": "arrivals.txt", "module": "cpu"}
        result = self.post("run", data)
        self.assertEqual(result["spans"][0], [0, 4, "P1"])
        self.assertEqual(result["summary"]["ticks"], "39")
        self.assertEqual(result["summary"]["avg_waiting"], "19.17")
        self.assertEqual(len(result["processes"]), 6)
        self.assertEqual(self.post("history", {})["runs"], [])
        comparison = self.post("compare", {**data, "field": "sched"})
        self.assertEqual(len(comparison["results"]), 6)

    def test_disk_textbook(self):
        result = self.post("compare", {"field": "disk", "workload": "disk_textbook.txt",
                                       "config": {"head": 53}})
        self.assertEqual([int(item["summary"]["head_movement"]) for item in result["results"]],
                         [640, 236, 236, 322])

    def test_paging(self):
        for name, policy, faults in [("paging_p1", "lru", "12"), ("clock_check", "clock", "7")]:
            run = simulate({"workload": name + ".txt", "config": {"paging": True, "replace": policy}})
            self.assertEqual(run["summary"]["page_faults"], faults)
            self.assertIn("installed in frame", run["output"])

    def test_deadlock(self):
        data = {"workload": "deadlock.txt", "config": {"quantum": 2, "deadlock-every": 5,
                                                      "max-ticks": 60}}
        self.assertTrue(simulate(data)["warning"])
        data["config"]["recover"] = "min-work"
        result = simulate(data)
        self.assertIn([15, "DEADLOCK t=15 pids: 1 2"], result["events"])
        self.assertEqual(result["summary"]["lost_work"], "4")

    def test_recovery_comparison(self):
        result = self.post("compare", {"field": "recover", "workload": "recover_textbook.txt",
                                       "config": {"sched": "fcfs", "deadlock-every": 5, "max-ticks": 60}})
        policies = {r["policy"]: r["summary"] for r in result["results"]}
        self.assertEqual(policies["off"]["deadlocks"], "1")
        self.assertEqual(policies["off"]["kills"], "0")
        self.assertEqual(policies["min-work"]["victims"], "P5")
        self.assertEqual(policies["max-held"]["victims"], "P3")
        self.assertEqual(policies["min-work"]["released_units"], "2")
        self.assertEqual(policies["max-held"]["released_units"], "6")
        by_policy = {r["policy"]: r["recoveries"] for r in result["results"]}
        self.assertEqual(by_policy["max-held"], [
            {"tick": 20, "pid": 3, "lost": 5, "released": [["A", 3], ["C", 3]]}])
        self.assertEqual(by_policy["off"], [])

    def test_detection_history(self):
        self.post("run", {"module": "detection", "workload": "recover_textbook.txt",
                          "config": {"sched": "fcfs", "deadlock-every": 5, "recover": "min-work"},
                          "save": True})
        saved = self.post("history", {})["runs"][0]
        self.assertEqual(saved["module"], "detection")
        self.assertEqual(saved["summary"]["deadlocks"], "1")

    def test_shifted_philosophers(self):
        rows = self.post("experiment", {"experiment": "shifted", "seed": 60})["rows"]
        self.assertEqual(len(rows), 16)
        for row in rows:
            self.assertEqual(row["shift"], 59)
            self.assertEqual(float(row["avg_detect_delay"]), -(9 + 59) % int(row["deadlock-every"]))
            self.assertEqual(row["lost_work"], "2")

    def test_two_cpus_and_rerun(self):
        # Expected values: docs/checks/multicpu.md, section 4.
        config = {"quantum": 2, "deadlock-every": 5, "recover": "min-work", "cpus": 2, "rerun": True}
        run = simulate({"workload": "deadlock.txt", "config": config})
        self.assertEqual(run["summary"]["finished"], "3/3")
        self.assertEqual(run["summary"]["avg_turnaround"], "12.67")
        self.assertEqual(run["summary"]["reruns"], "1")
        self.assertEqual({span[4] for span in run["spans"]}, {0, 1})
        self.assertIn([6, 7, "P1", "", 0], run["spans"])
        self.assertIn([6, 8, "P3", "", 1], run["spans"])
        # Report only cannot rerun anyone, so Compare leaves the option out there.
        compared = self.post("compare", {"field": "recover", "workload": "deadlock.txt",
                                         "config": {**config, "max-ticks": 60}})
        finished = {r["policy"]: r["summary"]["finished"] for r in compared["results"]}
        self.assertEqual(finished, {"off": "1/3", "min-work": "3/3", "max-held": "3/3"})

    def test_check_cost(self):
        run = simulate({"workload": "deadlock.txt", "config": {
            "quantum": 2, "deadlock-every": 5, "recover": "min-work", "check-cost": 1}})
        self.assertEqual(run["summary"]["cpu_kernel"], "3")
        self.assertEqual([s[:2] for s in run["spans"] if s[2] == "K"], [[6, 7], [11, 12], [16, 17]])

    def test_cpu_experiments(self):
        rows = self.post("experiment", {"experiment": "rings", "seed": 3})["rows"]
        self.assertEqual(len(rows), 32)
        self.assertEqual({r["seed"] for r in rows}, {3})
        self.assertEqual({r["kills"] for r in rows}, {"1"})
        rows = self.post("experiment", {"experiment": "repeated_cost1", "seed": 1})["rows"]
        self.assertEqual(len(rows), 27)
        self.assertEqual({r["finished"] for r in rows}, {"8/8"})

    def test_random_rounds(self):
        settings = {"seed": 1, "procs": 4, "arrive-max": 0, "pages": 4, "locality": 0.8, "io": 0,
                    "disk": 0, "disk-pattern": "random", "burst-min": 1, "burst-max": 3,
                    "bursts-min": 1, "bursts-max": 1, "io-len-min": 1, "io-len-max": 1,
                    "resources": 3, "resource-pattern": "random", "rounds": 2}
        self.assertEqual(self.post("generate", settings)["output"].count("acquire"), 16)

    def test_editor_and_history(self):
        source = "process A,B arrive=0\n cpu 2\nend\n"
        result = self.post("run", {"workload": "custom", "module": "cpu",
                                   "source": source, "save": True})
        self.assertEqual(result["processes"][0]["name"], "A,B")
        saved = self.post("history", {})["runs"][0]
        self.assertEqual(self.post("restore", {"id": saved["id"]})["source"], source)
        self.post("run", {"workload": "custom", "module": "cpu", "source": "invalid"}, 400)

    def test_disallowed_options(self):
        for options in [{"sched": "rr --trace"}, {"paging": "yes"}, {"frames": -1},
                        {"max-ticks": 20001}, {"csv": "results.csv"}, {"recover": "min-work"},
                        {"cpus": 0}, {"cpus": 17}, {"rerun": True}, {"rerun": 1},
                        {"check-cost": 1}, {"check-cost": 5, "deadlock-every": 5}]:
            self.post("run", {"workload": "basic.txt", "module": "cpu", "config": options}, 400)
        self.post("sample", {"name": "../README.md"}, 400)
        self.post("experiment", {"experiment": "io", "seed": "1-100"}, 400)

    def test_quantum_and_locality_sweeps(self):
        rows = self.post("experiment", {"experiment": "quantum", "seed": 1})["rows"]
        self.assertEqual({(r["sched"], int(r["quantum"])) for r in rows},
                         {(s, q) for s in ("rr", "mlfq") for q in (1, 2, 4, 6, 8, 12, 16)})
        self.assertTrue(all(int(r["page_faults"]) > 0 and float(r["avg_response"]) >= 0
                            and int(r["context_switches"]) > 0 for r in rows))
        rows = self.post("experiment", {"experiment": "locality", "seed": 1})["rows"]
        self.assertEqual({(r["disk-pattern"], r["disk"]) for r in rows},
                         {(p, d) for p in ("random", "local") for d in ("fcfs", "sstf", "scan", "clook")})
        self.assertTrue(all(float(r["avg_fault_service"]) > 0 and int(r["head_movement"]) > 0
                            and float(r["avg_disk_wait"]) >= 0 for r in rows))

    def test_experiment_runner(self):
        rows = self.post("experiment", {"experiment": "belady", "seed": 1})["rows"]
        self.assertEqual(len(rows), 18)
        self.assertEqual([r["page_faults"] for r in rows if r["replace"] == "fifo"
                          and r["frames"] in ("3", "4")], ["9", "10"])
        control = self.post("experiment", {"experiment": "ordered", "seed": 1})["rows"]
        self.assertTrue(all(r["kills"] == "0" for r in control))
