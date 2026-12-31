import json
import re
from django.http import JsonResponse
from django.shortcuts import render
from django.urls import path
from django.views.decorators.http import require_POST

from .engine import DEFAULTS, POLICIES, SAMPLES, CHECKS, ROOT, generate, simulate, command
from .experiments import experiment, SAVED
from .models import Run

MODULES = ("cpu", "sync", "memory", "disk", "detection", "deadlock")


def recovery_details(events):
    victims = []
    for tick, message in events:
        kill = re.match(r"RECOVER t=\d+ kill P(\d+) .* cpu=(\d+)$", message)
        if kill:
            victims.append(dict(tick=tick, pid=int(kill[1]), lost=int(kill[2]), released=[]))
        elif victims and victims[-1]["tick"] == tick:
            release = re.match(r"P(\d+) release\((.+),(\d+)\)", message)
            if release and int(release[1]) == victims[-1]["pid"]:
                victims[-1]["released"].append((release[2], int(release[3])))
    return victims


def index(request):
    boot = dict(defaults=DEFAULTS, policies=POLICIES, samples=list(SAMPLES),
                checks=list(CHECKS), built=(ROOT / "ossim").is_file(),
                saved=[key for key, p in SAVED.items() if p.is_file()])
    return render(request, "index.html", {"boot": boot})


@require_POST
def api(request, action):
    try:
        data = json.loads(request.body)
        if not isinstance(data, dict):
            raise ValueError("Expected a JSON object.")
        if action == "run":
            module = data.get("module")
            if module not in MODULES:
                raise ValueError("Unknown module.")
            result = simulate(data)
            if data.get("save"):
                Run.objects.create(module=module, config=result["config"], summary=result["summary"],
                                   workload=result["workload"], source=result["source"])
                Run.objects.exclude(pk__in=Run.objects.order_by("-id").values("id")[:50]).delete()
        elif action == "history":
            result = {"runs": list(Run.objects.order_by("-id").values("id", "module", "workload",
                                                                       "config", "summary", "created"))}
        elif action == "restore":
            result = Run.objects.values().get(pk=data.get("id"))
        elif action == "compare":
            field = data.get("field")
            if field not in ("sched", "replace", "disk", "recover"):
                raise ValueError("Invalid comparison.")
            results = []
            for value in POLICIES[field]:
                cfg = {**data.get("config", {}), field: value}
                if field == "disk" and data.get("workload") == "disk_textbook.txt":
                    cfg["direction"] = "down" if value == "scan" else "up"
                if field == "replace":
                    cfg["paging"] = True
                if value == "off":
                    cfg["rerun"] = False
                result = simulate({**data, "config": cfg}, trace=field == "recover" and value != "off")
                if field == "recover":
                    victims = recovery_details(result.get("events", []))
                    result = {k: result[k] for k in ("command", "output", "status", "summary")}
                    result["recoveries"] = victims
                    result["summary"]["victims"] = ", ".join(f"P{v['pid']}" for v in victims) or "—"
                    units = sum(n for v in victims for _, n in v["released"])
                    result["summary"]["released_units"] = str(units)
                    result["summary"].setdefault("avg_detect_delay", "—")
                results.append(dict(result, policy=value))
            result = {"results": results}
        elif action == "generate":
            result = generate(data)
        elif action == "experiment":
            result = experiment(data)
        elif action == "validate":
            result = command(["make", "test"], timeout=120, check=False)
            result["tests"] = re.findall(r"^(PASS|SKIP|FAIL)\s+(.+)$", result["output"], re.M)
        elif action in ("sample", "check"):
            catalog = SAMPLES if action == "sample" else CHECKS
            result = {"text": catalog[data["name"]].read_text(encoding="utf8")}
        else:
            return JsonResponse({"error": "Unknown action."}, status=404)
        return JsonResponse(result)
    except (KeyError, TypeError, Run.DoesNotExist):
        return JsonResponse({"error": "Invalid or missing input."}, status=400)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)


urlpatterns = [path("", index), path("api/<str:action>/", api)]
