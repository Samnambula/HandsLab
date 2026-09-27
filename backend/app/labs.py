"""Bounded educational simulations. Robot programs are parsed, never evaluated as code."""
from dataclasses import dataclass
import re

from fastapi import APIRouter, HTTPException

from .schemas import EngineeringConfig, LabConfig, ProgrammingConfig

router = APIRouter(prefix="/api/labs", tags=["Interactive labs"])
DIRECTIONS = ("north", "east", "south", "west")
VECTORS = ((0, -1), (1, 0), (0, 1), (-1, 0))
MAX_STEPS = 200


@dataclass(frozen=True)
class Token:
    value: str
    line: int


def syntax_error(line, message):
    raise HTTPException(422, f"Строка {line}: {message}")


def tokenize(code):
    tokens = []
    for line_number, line in enumerate(code.splitlines(), 1):
        line = line.split("#", 1)[0]
        position = 0
        while position < len(line):
            if line[position].isspace():
                position += 1
                continue
            match = re.match(r"[a-zA-Z_]+|[0-9]+|[{}]", line[position:])
            if not match:
                syntax_error(line_number, f"недопустимый символ «{line[position]}»")
            tokens.append(Token(match.group().lower(), line_number))
            if len(tokens) > 800:
                syntax_error(line_number, "слишком длинная программа. Сократите число команд")
            position += len(match.group())
    return tokens


def parse_program(code):
    tokens = tokenize(code)
    position, nodes = 0, 0

    def block(depth=0, opening_line=None):
        nonlocal position, nodes
        result = []
        while position < len(tokens):
            token = tokens[position]
            if token.value == "}":
                if opening_line is None:
                    syntax_error(token.line, "лишняя закрывающая скобка }")
                position += 1
                return result
            position += 1
            nodes += 1
            if nodes > 300:
                syntax_error(token.line, "слишком много команд. Используйте повторение")
            if token.value in {"forward", "left", "right"}:
                result.append((token.value, token.line, 1, []))
                continue
            if token.value not in {"repeat", "if_clear"}:
                syntax_error(token.line, f"неизвестная команда «{token.value}». Доступны forward, left, right, repeat и if_clear")
            count = 1
            if token.value == "repeat":
                if position >= len(tokens) or not tokens[position].value.isdigit():
                    syntax_error(token.line, "после repeat укажите число от 1 до 20")
                # Avoid converting a very long integer supplied by an untrusted program.
                count_text = tokens[position].value
                if len(count_text) > 2 or not 1 <= int(count_text) <= 20:
                    syntax_error(tokens[position].line, "число повторов должно быть от 1 до 20")
                count = int(count_text)
                position += 1
            if position >= len(tokens) or tokens[position].value != "{":
                syntax_error(token.line, "после условия или числа повторов нужна открывающая скобка {")
            if depth >= 3:
                syntax_error(token.line, "допускается не больше трёх вложенных блоков")
            position += 1
            result.append((token.value, token.line, count, block(depth + 1, token.line)))
        if opening_line is not None:
            syntax_error(opening_line, "для этого блока не хватает закрывающей скобки }")
        return result

    return block()


def robot_grid(challenge):
    if challenge == "delivery":
        obstacles = {(2, 5), (2, 4), (3, 3), (4, 3)}
    else:
        path = {(0, 5), (1, 5), (1, 4), (2, 4), (2, 3), (3, 3),
                (3, 2), (4, 2), (4, 1), (5, 1), (5, 0)}
        obstacles = {(x, y) for x in range(6) for y in range(6)} - path
    return {"size": 6, "start": {"x": 0, "y": 5, "direction": "east"},
            "goal": {"x": 5, "y": 0}, "obstacles": [{"x": x, "y": y} for x, y in sorted(obstacles)]}


def run_programming(config: ProgrammingConfig):
    program = parse_program(config.code)
    grid = robot_grid(config.challenge)
    obstacles = {(cell["x"], cell["y"]) for cell in grid["obstacles"]}
    x, y, direction, steps, visits = 0, 5, 1, 0, 0
    trace = [{"x": x, "y": y, "direction": DIRECTIONS[direction], "command": "start", "line": 0}]
    reason = None

    def next_cell():
        dx, dy = VECTORS[direction]
        return x + dx, y + dy

    def clear():
        nx, ny = next_cell()
        return 0 <= nx < 6 and 0 <= ny < 6 and (nx, ny) not in obstacles

    def execute(nodes):
        nonlocal x, y, direction, steps, visits, reason
        for command, line, count, children in nodes:
            visits += 1
            # Empty nested loops are also bounded, without expanding the AST.
            if visits > 20000:
                reason = "limit"
                return
            if command in {"repeat", "if_clear"}:
                if command == "if_clear" and not clear():
                    continue
                for _ in range(count):
                    execute(children)
                    if reason:
                        return
                continue
            if steps >= MAX_STEPS:
                reason = "limit"
                return
            steps += 1
            if command == "forward":
                if clear():
                    x, y = next_cell()
                else:
                    reason = "collision"
            elif command == "left":
                direction = (direction - 1) % 4
            else:
                direction = (direction + 1) % 4
            trace.append({"x": x, "y": y, "direction": DIRECTIONS[direction], "command": command, "line": line})
            if reason:
                return

    execute(program)
    reason = reason or ("goal" if (x, y) == (5, 0) else "incomplete")
    success = reason == "goal"
    summaries = {"goal": "Робот доставил посылку в отмеченную клетку.",
                 "collision": "Робот встретил препятствие или край поля. Измените маршрут и попробуйте ещё раз.",
                 "incomplete": "Программа завершилась, но робот ещё не у цели. Дополните маршрут.",
                 "limit": "Достигнут лимит выполнения программы. Сократите повторы; разрешено до 200 движений и поворотов."}
    return {"kind": "programming", "config": config.model_dump(), "success": success, "summary": summaries[reason],
            "grid": grid, "trace": trace, "steps": steps, "reason": reason,
            "metrics": [{"label": "Команд выполнено", "value": str(steps)},
                        {"label": "До цели по клеткам", "value": str(abs(5 - x) + abs(y))}]}


def run_engineering(config: EngineeringConfig):
    # Teaching model: a homogeneous, perfectly bonded, simply supported beam;
    # central point load, small elastic deflections. Constants are model assumptions.
    elastic_modulus, strength, gravity = 2e9, 12e6, 9.81
    length, width, thickness = config.span_cm / 100, config.width_cm / 100, config.layers * .002
    b, h = (width, thickness) if config.orientation == "flat" else (thickness, width)
    inertia = b * h ** 3 / 12
    force = config.load_g / 1000 * gravity
    deflection = force * length ** 3 / (48 * elastic_modulus * inertia)
    stress = force * length * h / (8 * inertia)
    deflection_limit = length / 150
    max_force = min(deflection_limit * 48 * elastic_modulus * inertia / length ** 3,
                    strength * 8 * inertia / (length * h))
    success = deflection <= deflection_limit and stress <= strength
    goal_met = success and config.span_cm >= 40 and config.load_g >= 500 and config.layers <= 3
    summary = ("Мост выдержал нагрузку в учебной модели." if success else
               "В учебной модели превышен допустимый прогиб или напряжение. Измените конструкцию и сравните результат.")
    return {"kind": "engineering", "config": config.model_dump(), "success": success, "summary": summary,
            "deflection_mm": round(deflection * 1000, 4), "deflection_limit_mm": round(deflection_limit * 1000, 4),
            "stress_mpa": round(stress / 1e6, 4), "strength_limit_mpa": strength / 1e6,
            "max_load_g": round(max_force / gravity * 1000, 1),
            "material_cm3": round(config.span_cm * config.width_cm * (config.layers * .2), 1),
            "goal_met": goal_met,
            "metrics": [{"label": "Прогиб", "value": f"{deflection * 1000:.2f} мм"},
                        {"label": "Предельная нагрузка модели", "value": f"{max_force / gravity * 1000:.0f} г"},
                        {"label": "Объём материала", "value": f"{config.span_cm * config.width_cm * (config.layers * .2):.1f} см³"}]}


def run_lab(config: LabConfig):
    return run_programming(config) if isinstance(config, ProgrammingConfig) else run_engineering(config)


@router.post("/run")
def run(body: LabConfig):
    return run_lab(body)
