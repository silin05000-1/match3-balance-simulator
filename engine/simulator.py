"""Pure-Python Match-3 level balance simulator.

The module implements a small but complete match-3 engine (matches, cascades,
special pieces, blockers), two player strategies and a Monte Carlo balance
report. It has no runtime dependencies outside the standard library.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Sequence

__version__ = "0.1.0"

NORMAL = "normal"
LINE_H = "line_h"
LINE_V = "line_v"
BOMB = "bomb"
RAINBOW = "rainbow"
BLOCKER = "blocker"
EMPTY = "empty"

MATCHABLE_KINDS = {NORMAL, LINE_H, LINE_V, BOMB}
SPECIAL_KINDS = {LINE_H, LINE_V, BOMB, RAINBOW}
SPECIAL_WEIGHTS = {RAINBOW: 100, BOMB: 60, LINE_H: 40, LINE_V: 40}

DEFAULT_CONFIG: dict[str, Any] = {
    "rows": 8,
    "cols": 8,
    "num_colors": 5,
    "max_moves": 20,
    "target_score": 1200,
    "target_color": None,
    "target_color_count": None,
    "blocker_ratio": 0.0,
}


@dataclass(frozen=True)
class Tile:
    kind: str = NORMAL
    color: int = -1


@dataclass(frozen=True)
class MatchGroup:
    cells: tuple[tuple[int, int], ...]
    color: int
    special: str | None
    max_len: int
    shapes: tuple[str, ...]


EMPTY_TILE = Tile(kind=EMPTY, color=-1)
BLOCKER_TILE = Tile(kind=BLOCKER, color=-1)


def normal_tile(color: int) -> Tile:
    return Tile(kind=NORMAL, color=color)


def is_matchable(tile: Tile) -> bool:
    return tile.kind in MATCHABLE_KINDS and tile.color >= 0


def in_bounds(r: int, c: int, rows: int, cols: int) -> bool:
    return 0 <= r < rows and 0 <= c < cols


def copy_board(board: list[list[Tile]]) -> list[list[Tile]]:
    return [row[:] for row in board]


# ---------------------------------------------------------------------------
# Match detection
# ---------------------------------------------------------------------------


def _scan_runs(board: list[list[Tile]], orientation: str) -> list[dict[str, Any]]:
    rows, cols = len(board), len(board[0])
    runs: list[dict[str, Any]] = []

    if orientation == "h":
        for r in range(rows):
            c = 0
            while c < cols:
                tile = board[r][c]
                if not is_matchable(tile):
                    c += 1
                    continue
                color = tile.color
                start = c
                while c + 1 < cols and is_matchable(board[r][c + 1]) and board[r][c + 1].color == color:
                    c += 1
                length = c - start + 1
                if length >= 3:
                    runs.append(
                        {
                            "cells": [(r, x) for x in range(start, c + 1)],
                            "orientation": "h",
                            "length": length,
                            "color": color,
                        }
                    )
                c += 1
    else:
        for c in range(cols):
            r = 0
            while r < rows:
                tile = board[r][c]
                if not is_matchable(tile):
                    r += 1
                    continue
                color = tile.color
                start = r
                while r + 1 < rows and is_matchable(board[r + 1][c]) and board[r + 1][c].color == color:
                    r += 1
                length = r - start + 1
                if length >= 3:
                    runs.append(
                        {
                            "cells": [(x, c) for x in range(start, r + 1)],
                            "orientation": "v",
                            "length": length,
                            "color": color,
                        }
                    )
                r += 1
    return runs


def _run_through(board: list[list[Tile]], pos: tuple[int, int], orientation: str) -> dict[str, Any] | None:
    """Return the matching run passing through ``pos``, if any."""
    rows, cols = len(board), len(board[0])
    r, c = pos
    tile = board[r][c]
    if not is_matchable(tile):
        return None

    color = tile.color
    dr, dc = (0, 1) if orientation == "h" else (1, 0)
    start = pos
    pr, pc = r - dr, c - dc
    while in_bounds(pr, pc, rows, cols) and is_matchable(board[pr][pc]) and board[pr][pc].color == color:
        start = (pr, pc)
        pr, pc = pr - dr, pc - dc

    cells = [start]
    nr, nc = start[0] + dr, start[1] + dc
    while in_bounds(nr, nc, rows, cols) and is_matchable(board[nr][nc]) and board[nr][nc].color == color:
        cells.append((nr, nc))
        nr, nc = nr + dr, nc + dc

    if len(cells) < 3:
        return None
    return {"cells": cells, "orientation": orientation, "length": len(cells), "color": color}


def merge_runs(runs: list[dict[str, Any]]) -> list[MatchGroup]:
    """Merge intersecting runs into L/T groups and decide special rewards."""
    if not runs:
        return []

    parent = list(range(len(runs)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i in range(len(runs)):
        cells_i = set(runs[i]["cells"])
        for j in range(i + 1, len(runs)):
            if runs[i]["color"] == runs[j]["color"] and cells_i & set(runs[j]["cells"]):
                union(i, j)

    buckets: dict[int, list[dict[str, Any]]] = {}
    for i, run in enumerate(runs):
        buckets.setdefault(find(i), []).append(run)

    groups: list[MatchGroup] = []
    for members in buckets.values():
        cells = tuple(sorted({cell for run in members for cell in run["cells"]}))
        max_len = max(run["length"] for run in members)
        shapes = tuple(sorted({run["orientation"] for run in members}))

        if max_len >= 5:
            special: str | None = RAINBOW
        elif "h" in shapes and "v" in shapes:
            special = BOMB
        elif max_len == 4:
            length4 = next(run for run in members if run["length"] == 4)
            special = LINE_H if length4["orientation"] == "h" else LINE_V
        else:
            special = None

        groups.append(
            MatchGroup(
                cells=cells,
                color=members[0]["color"],
                special=special,
                max_len=max_len,
                shapes=shapes,
            )
        )
    return groups


def find_matches(board: list[list[Tile]]) -> list[MatchGroup]:
    """Find all match groups on the board."""
    return merge_runs(_scan_runs(board, "h") + _scan_runs(board, "v"))


def local_match_groups(board: list[list[Tile]], positions: Sequence[tuple[int, int]]) -> list[MatchGroup]:
    """Find match groups created around the swapped cells (fast move scoring)."""
    runs: list[dict[str, Any]] = []
    for pos in positions:
        for orientation in ("h", "v"):
            run = _run_through(board, pos, orientation)
            if run is not None:
                runs.append(run)
    return merge_runs(runs)


# ---------------------------------------------------------------------------
# Board mechanics
# ---------------------------------------------------------------------------


def choose_spawn_cell(
    group: MatchGroup, preferred: tuple[tuple[int, int], ...] = ()
) -> tuple[int, int]:
    for pos in preferred:
        if pos in group.cells:
            return pos
    return group.cells[len(group.cells) // 2]


def special_effect_cells(board: list[list[Tile]], pos: tuple[int, int]) -> set[tuple[int, int]]:
    r, c = pos
    rows, cols = len(board), len(board[0])
    kind = board[r][c].kind
    if kind == LINE_H:
        return {(r, x) for x in range(cols)}
    if kind == LINE_V:
        return {(x, c) for x in range(rows)}
    if kind == BOMB:
        return {
            (x, y)
            for x in range(max(0, r - 1), min(rows, r + 2))
            for y in range(max(0, c - 1), min(cols, c + 2))
        }
    return set()


def apply_gravity_and_refill(board: list[list[Tile]], num_colors: int, rng: random.Random) -> None:
    """Drop tiles down, respecting blockers, and refill empty cells."""
    rows, cols = len(board), len(board[0])
    for c in range(cols):
        write = rows - 1
        for r in range(rows - 1, -1, -1):
            tile = board[r][c]
            if tile.kind == BLOCKER:
                write = r - 1
                continue
            if tile.kind != EMPTY:
                board[write][c] = tile
                if write != r:
                    board[r][c] = EMPTY_TILE
                write -= 1
        for r in range(write, -1, -1):
            if board[r][c].kind != BLOCKER:
                board[r][c] = normal_tile(rng.randrange(num_colors))


def resolve_cascades(
    board: list[list[Tile]],
    cfg: dict[str, Any],
    rng: random.Random,
    preferred_spawn: tuple[int, int] | None = None,
    max_cascades: int = 30,
) -> dict[str, Any]:
    """Resolve matches, specials, gravity and cascades for one move."""
    score = 0
    cascades = 0
    max_multiplier = 1
    specials_created = 0
    collected: dict[int, int] = {}
    preferred = (preferred_spawn,) if preferred_spawn is not None else ()

    while cascades < max_cascades:
        groups = find_matches(board)
        if not groups:
            break

        cascades += 1
        max_multiplier = cascades
        to_clear: set[tuple[int, int]] = set()
        spawns: dict[tuple[int, int], tuple[str, int]] = {}

        for group in groups:
            to_clear.update(group.cells)
            if group.special is not None:
                pos = choose_spawn_cell(group, preferred if cascades == 1 else ())
                spawns[pos] = (group.special, group.color)
            for pos in group.cells:
                if board[pos[0]][pos[1]].kind in {LINE_H, LINE_V, BOMB}:
                    to_clear.update(special_effect_cells(board, pos))

        for pos in spawns:
            to_clear.discard(pos)

        cleared = 0
        for r, c in to_clear:
            tile = board[r][c]
            if tile.kind in (BLOCKER, EMPTY):
                continue
            if tile.color >= 0:
                collected[tile.color] = collected.get(tile.color, 0) + 1
            board[r][c] = EMPTY_TILE
            cleared += 1

        for (r, c), (kind, color) in spawns.items():
            board[r][c] = Tile(kind=kind, color=color)
            specials_created += 1

        score += cleared * 10 * cascades + len(spawns) * 60
        apply_gravity_and_refill(board, int(cfg["num_colors"]), rng)

    return {
        "score": score,
        "cascades": cascades,
        "max_multiplier": max_multiplier,
        "specials_created": specials_created,
        "collected": collected,
    }


def clear_rainbow(
    board: list[list[Tile]], target_color: int | None, cfg: dict[str, Any], rng: random.Random
) -> dict[str, Any]:
    """Activate a rainbow piece: clear one color, or the whole board for two rainbows."""
    rows, cols = len(board), len(board[0])
    to_clear: set[tuple[int, int]] = set()
    for r in range(rows):
        for c in range(cols):
            tile = board[r][c]
            if tile.kind in (BLOCKER, EMPTY):
                continue
            if target_color is None or tile.color == target_color:
                to_clear.add((r, c))

    collected: dict[int, int] = {}
    for r, c in to_clear:
        tile = board[r][c]
        if tile.color >= 0:
            collected[tile.color] = collected.get(tile.color, 0) + 1
        board[r][c] = EMPTY_TILE

    apply_gravity_and_refill(board, int(cfg["num_colors"]), rng)
    return {
        "score": len(to_clear) * 25,
        "cascades": 1,
        "max_multiplier": 1,
        "specials_created": 0,
        "collected": collected,
    }


def is_adjacent(a: tuple[int, int], b: tuple[int, int]) -> bool:
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) == 1


def swap_tiles(board: list[list[Tile]], a: tuple[int, int], b: tuple[int, int]) -> None:
    board[a[0]][a[1]], board[b[0]][b[1]] = board[b[0]][b[1]], board[a[0]][a[1]]


def try_move(
    board: list[list[Tile]],
    a: tuple[int, int],
    b: tuple[int, int],
    cfg: dict[str, Any],
    rng: random.Random,
) -> tuple[bool, dict[str, Any]]:
    """Apply a move in place. Returns False (and reverts) when the move is invalid."""
    rows, cols = len(board), len(board[0])
    if not is_adjacent(a, b) or not in_bounds(*b, rows, cols):
        return False, {}
    if board[a[0]][a[1]].kind == BLOCKER or board[b[0]][b[1]].kind == BLOCKER:
        return False, {}

    first, second = board[a[0]][a[1]], board[b[0]][b[1]]
    swap_tiles(board, a, b)

    if first.kind == RAINBOW or second.kind == RAINBOW:
        target_color = None if first.kind == RAINBOW and second.kind == RAINBOW else (
            second.color if first.kind == RAINBOW else first.color
        )
        return True, clear_rainbow(board, target_color, cfg, rng)

    if not find_matches(board):
        swap_tiles(board, a, b)
        return False, {}

    return True, resolve_cascades(board, cfg, rng, preferred_spawn=b)


def valid_moves(board: list[list[Tile]]) -> list[tuple[tuple[int, int], tuple[int, int]]]:
    """Enumerate all currently valid adjacent swaps."""
    rows, cols = len(board), len(board[0])
    moves: list[tuple[tuple[int, int], tuple[int, int]]] = []
    for r in range(rows):
        for c in range(cols):
            if board[r][c].kind == BLOCKER:
                continue
            for dr, dc in ((0, 1), (1, 0)):
                nr, nc = r + dr, c + dc
                if not in_bounds(nr, nc, rows, cols) or board[nr][nc].kind == BLOCKER:
                    continue
                a, b = (r, c), (nr, nc)
                probe = copy_board(board)
                swap_tiles(probe, a, b)
                if (
                    probe[a[0]][a[1]].kind == RAINBOW
                    or probe[b[0]][b[1]].kind == RAINBOW
                    or local_match_groups(probe, [a, b])
                ):
                    moves.append((a, b))
    return moves


def evaluate_move(
    board: list[list[Tile]],
    a: tuple[int, int],
    b: tuple[int, int],
    cfg: dict[str, Any],
) -> float:
    """Instant heuristic weight used by the greedy agent."""
    probe = copy_board(board)
    swap_tiles(probe, a, b)
    if probe[a[0]][a[1]].kind == RAINBOW or probe[b[0]][b[1]].kind == RAINBOW:
        return 200.0 + len(probe) * len(probe[0])

    groups = local_match_groups(probe, [a, b])
    if not groups:
        return float("-inf")

    weight = 0.0
    for group in groups:
        weight += len(group.cells) * 10
        weight += SPECIAL_WEIGHTS.get(group.special or "", 0)
        weight += (sum(r for r, _ in group.cells) / len(group.cells)) * 3
    return weight


def choose_move(
    board: list[list[Tile]],
    cfg: dict[str, Any],
    strategy: str,
    rng: random.Random,
) -> tuple[tuple[int, int], tuple[int, int]] | None:
    moves = valid_moves(board)
    if not moves:
        return None
    if strategy == "random":
        return rng.choice(moves)

    best = moves[0]
    best_weight = float("-inf")
    for move in moves:
        weight = evaluate_move(board, move[0], move[1], cfg)
        if weight > best_weight:
            best, best_weight = move, weight
    return best


# ---------------------------------------------------------------------------
# Game loop and Monte Carlo
# ---------------------------------------------------------------------------


def generate_board(cfg: dict[str, Any], rng: random.Random) -> list[list[Tile]]:
    rows, cols = int(cfg["rows"]), int(cfg["cols"])
    colors = int(cfg["num_colors"])
    ratio = float(cfg["blocker_ratio"])

    def build(blockers: float) -> list[list[Tile]]:
        return [
            [
                BLOCKER_TILE if rng.random() < blockers else normal_tile(rng.randrange(colors))
                for _ in range(cols)
            ]
            for _ in range(rows)
        ]

    for _ in range(100):
        board = build(ratio)
        if not find_matches(board) and valid_moves(board):
            return board
    while True:
        board = build(0.0)
        if not find_matches(board) and valid_moves(board):
            return board


def goal_reached(score: int, collected: dict[int, int], cfg: dict[str, Any]) -> bool:
    target_score = cfg.get("target_score")
    if target_score is not None and score >= int(target_score):
        return True
    target_color = cfg.get("target_color")
    if target_color is not None:
        need = int(cfg.get("target_color_count") or 0)
        if collected.get(int(target_color), 0) >= need:
            return True
    return False


def run_game(cfg: dict[str, Any], strategy: str, rng: random.Random) -> dict[str, Any]:
    board = generate_board(cfg, rng)
    score = 0
    cascades = 0
    max_multiplier = 1
    moves_used = 0
    collected: dict[int, int] = {}

    for _ in range(int(cfg["max_moves"])):
        move = choose_move(board, cfg, strategy, rng)
        if move is None:
            break
        ok, result = try_move(board, move[0], move[1], cfg, rng)
        if not ok:
            break
        moves_used += 1
        score += int(result.get("score", 0))
        cascades += int(result.get("cascades", 0))
        max_multiplier = max(max_multiplier, int(result.get("max_multiplier", 1)))
        for color, count in result.get("collected", {}).items():
            collected[color] = collected.get(color, 0) + count
        if goal_reached(score, collected, cfg):
            break

    moves_left = int(cfg["max_moves"]) - moves_used
    won = goal_reached(score, collected, cfg)
    return {
        "win": won,
        "score": score,
        "moves_used": moves_used,
        "moves_left": moves_left,
        "cascades": cascades,
        "max_multiplier": max_multiplier,
        "collected": collected,
    }


def difficulty_label(winrate: float) -> str:
    if winrate > 75:
        return "Too Easy"
    if winrate >= 35:
        return "Balanced"
    if winrate >= 15:
        return "Hard"
    return "Paywall / Spike"


def normalize_config(config: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    cfg.update(config or {})
    cfg["rows"] = max(4, min(12, int(cfg["rows"])))
    cfg["cols"] = max(4, min(12, int(cfg["cols"])))
    cfg["num_colors"] = max(3, min(7, int(cfg["num_colors"])))
    cfg["max_moves"] = max(1, min(100, int(cfg["max_moves"])))
    cfg["blocker_ratio"] = max(0.0, min(0.3, float(cfg["blocker_ratio"])))
    if cfg.get("target_color") is not None:
        cfg["target_score"] = None
    return cfg


def run_monte_carlo(
    config: dict[str, Any] | None = None,
    num_games: int = 500,
    strategy: str = "greedy",
    seed: int | None = None,
) -> dict[str, Any]:
    """Run ``num_games`` simulations and return balance metrics."""
    if strategy not in {"greedy", "random"}:
        raise ValueError("strategy must be 'greedy' or 'random'")
    num_games = max(1, int(num_games))
    cfg = normalize_config(config)
    rng = random.Random(seed)

    games = [run_game(cfg, strategy, rng) for _ in range(num_games)]
    wins = sum(1 for game in games if game["win"])
    winrate = round(100.0 * wins / num_games, 2)

    distribution = {str(i): 0 for i in range(int(cfg["max_moves"]) + 1)}
    distribution_wins = {str(i): 0 for i in range(int(cfg["max_moves"]) + 1)}
    distribution_losses = {str(i): 0 for i in range(int(cfg["max_moves"]) + 1)}
    for game in games:
        key = str(game["moves_left"])
        distribution[key] += 1
        if game["win"]:
            distribution_wins[key] += 1
        else:
            distribution_losses[key] += 1

    near_misses = sum(
        1 for game in games if not game["win"] and 1 <= game["moves_left"] <= 2
    )

    return {
        "games": num_games,
        "strategy": strategy,
        "seed": seed,
        "winrate": winrate,
        "avg_moves_left": round(sum(g["moves_left"] for g in games) / num_games, 2),
        "avg_score": round(sum(g["score"] for g in games) / num_games, 1),
        "avg_cascades": round(sum(g["cascades"] for g in games) / num_games, 2),
        "avg_combo_multiplier": round(sum(g["max_multiplier"] for g in games) / num_games, 2),
        "near_miss_rate": round(100.0 * near_misses / num_games, 2),
        "distribution_moves_left": distribution,
        "distribution_wins_left": distribution_wins,
        "distribution_losses_left": distribution_losses,
        "difficulty_label": difficulty_label(winrate),
        "config": cfg,
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m engine.simulator",
        description="Monte Carlo balance simulator for match-3 levels.",
    )
    parser.add_argument("--games", type=int, default=500, help="Number of simulated games")
    parser.add_argument("--rows", type=int, default=8, help="Board rows")
    parser.add_argument("--cols", type=int, default=8, help="Board columns")
    parser.add_argument("--colors", type=int, default=5, help="Number of tile colors (4-6)")
    parser.add_argument("--moves", type=int, default=20, help="Move limit")
    parser.add_argument("--target", type=int, default=1200, help="Target score")
    parser.add_argument("--target-color", type=int, default=None, help="Target color index instead of score")
    parser.add_argument("--target-count", type=int, default=20, help="Target color pieces to collect")
    parser.add_argument("--blockers", type=float, default=0.0, help="Blocker ratio 0.0-0.3")
    parser.add_argument("--strategy", choices=["greedy", "random"], default="greedy")
    parser.add_argument("--seed", type=int, default=None, help="Random seed for reproducibility")
    parser.add_argument("--export", type=str, default=None, help="Write report to JSON file")
    parser.add_argument("--quiet", action="store_true", help="Do not print the report")
    return parser


def config_from_args(args: argparse.Namespace) -> dict[str, Any]:
    config: dict[str, Any] = {
        "rows": args.rows,
        "cols": args.cols,
        "num_colors": args.colors,
        "max_moves": args.moves,
        "target_score": args.target,
        "target_color": args.target_color,
        "target_color_count": args.target_count,
        "blocker_ratio": args.blockers,
    }
    return normalize_config(config)


def main(argv: Iterable[str] | None = None) -> int:
    args = build_parser().parse_args(list(argv) if argv is not None else None)
    report = run_monte_carlo(
        config_from_args(args),
        num_games=args.games,
        strategy=args.strategy,
        seed=args.seed,
    )

    if args.export:
        path = Path(args.export)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    if not args.quiet:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
