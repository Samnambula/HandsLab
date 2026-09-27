"""Real HTTP check of equipment-free labs, persisted attempts and teacher access."""
from uuid import uuid4
import httpx

BASE = "http://127.0.0.1:5173"
suffix = uuid4().hex[:8]
password = "STEMLabDemo_2026"

def call(client, method, path, body=None, expected=200):
    response = client.request(method, "/api" + path, json=body)
    assert response.status_code == expected, (path, response.status_code, response.text)
    return response.json() if response.content else None

with httpx.Client(base_url=BASE, headers={"Origin":BASE}, timeout=20) as teacher, \
     httpx.Client(base_url=BASE, headers={"Origin":BASE}, timeout=20) as student:
    catalog=call(student,"GET","/experiments")
    labs={item["id"]:item for item in catalog if item.get("lab")}
    assert set(labs)=={"robot-code","bridge-lab"}
    assert all(not item["materials"] for item in labs.values())
    robot={"kind":"programming","challenge":"delivery","code":"forward\nforward"}
    assert call(student,"POST","/labs/run",robot)["reason"]=="collision"
    call(student,"POST","/labs/run",{**robot,"code":"forward\nlaunch"},422)
    robot["code"]="left\nrepeat 5 { forward }\nright\nrepeat 5 { forward }"
    report=call(student,"POST","/labs/run",robot)
    assert report["success"] and report["steps"]==12
    assert report["trace"][-1]["x"]==5 and report["trace"][-1]["y"]==0
    stairs={**robot,"challenge":"stairs","code":"repeat 5 { forward left forward right }"}
    assert call(student,"POST","/labs/run",stairs)["success"]
    bridge={"kind":"engineering","span_cm":40,"width_cm":10,"layers":1,"load_g":500,"orientation":"flat"}
    weak=call(student,"POST","/labs/run",bridge)
    strong=call(student,"POST","/labs/run",{**bridge,"layers":3})
    edge=call(student,"POST","/labs/run",{**bridge,"orientation":"edge"})
    assert not weak["success"] and strong["success"] and strong["goal_met"]
    assert strong["deflection_mm"] < weak["deflection_mm"] and edge["material_cm3"]==weak["material_cm3"]
    users=[]
    for client,role in [(teacher,"teacher"),(student,"student")]:
        users.append(call(client,"POST","/auth/register",{"username":f"stem_{role}_{suffix}","display_name":"STEM демо "+role,"role":role,"password":password},201)["user"])
    classroom=call(teacher,"POST","/school/classes",{"name":"STEM: код и конструкции","age":12},201)
    call(student,"POST","/school/join",{"code":classroom["join_code"]})
    assignment=call(teacher,"POST","/school/assignments",{"classroom_id":classroom["id"],"experiment_id":"robot-code","title":"Доставь робота к цели","instructions":"Проверь и объясни алгоритм","due_at":None},201)
    payload={"answers":[1,0,2],"prediction":"Нужны два поворота","observation":"Циклы сократили программу","submission_id":str(uuid4()),"assignment_id":assignment["id"],"lab":robot}
    saved=call(student,"POST","/experiments/robot-code/submit",payload,201)
    assert saved["score"]==3
    assert call(student,"POST","/experiments/robot-code/submit",payload,201)["attempt_id"]==saved["attempt_id"]
    call(student,"POST","/experiments/robot-code/submit",{**payload,"lab":stairs},409)
    bridge_saved=call(student,"POST","/experiments/bridge-lab/submit",{"answers":[0,1,2],"observation":"Один слой не выдержал. В следующий раз усилю балку.","submission_id":str(uuid4()),"lab":bridge},201)
    progress=call(student,"GET","/progress")
    attempts={item["id"]:item for item in progress["attempts"]}
    assert attempts[saved["attempt_id"]]["lab_result"]==report
    assert attempts[bridge_saved["attempt_id"]]["lab_result"]==weak
    results=call(teacher,"GET","/school/teacher")["results"]
    assert len(results)==1 and results[0]["lab_result"]==report
    assert call(student,"GET","/school/student")["assignments"][0]["lab_result"]==report
    call(teacher,"POST","/school/feedback",{"attempt_id":saved["attempt_id"],"feedback":"Цикл выбран верно. Сравни с маршрутом Лестница."})
    call(student,"POST","/auth/logout",{},204)
    call(student,"POST","/auth/login",{"username":users[1]["username"],"password":password})
    assert len(call(student,"GET","/progress")["attempts"])==2
    print("Labs passed: robot collision, syntax, delivery, stairs; beam failure, reinforcement, rotation; quiz, idempotency, persistence, teacher report and feedback.")
    print("Synthetic teacher:",users[0]["username"])
    print("Synthetic student:",users[1]["username"])
