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
                        {"max-ticks": 20001}, {"csv": "results.csv"}, {"recover": "min-work"}]:
            self.post("run", {"workload": "basic.txt", "module": "cpu", "config": options}, 400)
        self.post("sample", {"name": "../README.md"}, 400)
        self.post("experiment", {"experiment": "io", "seed": "1-100"}, 400)

    def test_experiment_runner(self):
        rows = self.post("experiment", {"experiment": "belady", "seed": 1})["rows"]
        self.assertEqual(len(rows), 18)
        self.assertEqual([r["page_faults"] for r in rows if r["replace"] == "fifo"
                          and r["frames"] in ("3", "4")], ["9", "10"])
        control = self.post("experiment", {"experiment": "ordered", "seed": 1})["rows"]
        self.assertTrue(all(r["kills"] == "0" for r in control))
