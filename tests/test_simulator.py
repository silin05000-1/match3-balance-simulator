import json
import random

from engine.simulator import (
    BLOCKER,
    BLOCKER_TILE,
    EMPTY,
    LINE_H,
    RAINBOW,
    apply_gravity_and_refill,
    difficulty_label,
    find_matches,
    local_match_groups,
    main,
    normal_tile,
    resolve_cascades,
    run_monte_carlo,
    swap_tiles,
    try_move,
    Tile,
)


def board_from(rows):
    return [[normal_tile(int(value)) for value in row.split()] for row in rows]


def test_find_matches_three_four_five():
    three = find_matches(board_from(["0 0 0 1", "2 3 4 5", "6 7 8 9"]))
    assert any(len(group.cells) == 3 and group.special is None for group in three)

    four = find_matches(board_from(["0 0 0 0 1", "2 3 4 5 6", "7 8 9 1 2"]))
    assert any(group.special == LINE_H and len(group.cells) == 4 for group in four)

    five = board_from(
        [
            "0 0 0 0 0 1",
            "2 3 4 5 6 7",
            "8 9 1 2 3 4",
            "5 6 7 8 9 1",
            "2 3 4 5 6 7",
        ]
    )
    assert any(group.special == RAINBOW for group in find_matches(five))


def test_l_shape_creates_bomb():
    board = board_from(
        [
            "9 9 0 9 9",
            "1 2 0 4 5",
            "3 4 0 6 7",
            "0 0 0 0 9",
            "8 8 8 9 9",
        ]
    )
    groups = [group for group in find_matches(board) if len(group.cells) > 4]
    assert groups
    assert groups[0].special == "bomb"
    assert set(groups[0].shapes) == {"h", "v"}


def test_local_match_groups_after_swap():
    board = board_from(
        [
            "0 1 0 0 2",
            "3 0 4 5 6",
            "7 8 9 1 2",
            "2 3 4 5 6",
            "7 8 9 1 2",
        ]
    )
    a, b = (0, 1), (1, 1)
    swap_tiles(board, a, b)
    groups = local_match_groups(board, [a, b])
    assert groups
    assert any(group.special == LINE_H for group in groups)


def test_cascades_terminate_at_cap():
    class ZeroRng:
        def randrange(self, n):
            return 0

        def random(self):
            return 0.0

    board = [[normal_tile(0) for _ in range(4)] for _ in range(4)]
    result = resolve_cascades(board, {"num_colors": 4}, ZeroRng(), max_cascades=5)
    assert result["cascades"] == 5
    assert result["max_multiplier"] == 5


def test_special_spawn_and_activation():
    board = board_from(
        [
            "1 2 3 4 5",
            "2 3 4 5 1",
            "3 4 5 1 2",
            "0 0 0 0 9",
            "5 1 2 3 4",
        ]
    )
    result = resolve_cascades(
        board,
        {"num_colors": 6},
        random.Random(3),
        preferred_spawn=(3, 1),
        max_cascades=1,
    )
    assert result["specials_created"] >= 1
    assert result["score"] > 0
    assert any(
        tile.kind in {"line_h", "line_v", "bomb", RAINBOW}
        for row in board
        for tile in row
    )


def test_rainbow_swap_clears_target_color():
    board = board_from(
        [
            "9 1 2 3",
            "4 5 6 7",
            "8 9 0 1",
            "2 3 4 5",
        ]
    )
    board[0][0] = Tile(kind=RAINBOW, color=-1)
    ok, result = try_move(board, (0, 0), (0, 1), {"num_colors": 6}, random.Random(5))
    assert ok is True
    assert result["collected"].get(1, 0) >= 1
    assert result["score"] > 0


def test_blocker_gravity_keeps_blocker_and_column_order():
    board = [
        [normal_tile(99)],
        [Tile(kind=EMPTY, color=-1)],
        [BLOCKER_TILE],
        [normal_tile(7)],
    ]
    apply_gravity_and_refill(board, 4, random.Random(2))
    assert board[2][0].kind == BLOCKER
    assert board[1][0].color == 99
    assert board[1][0].kind != EMPTY
    assert board[3][0].color == 7


def test_monte_carlo_metrics():
    report = run_monte_carlo(
        {"rows": 6, "cols": 6, "num_colors": 5, "max_moves": 12, "target_score": 600},
        num_games=20,
        strategy="greedy",
        seed=1,
    )
    expected = {
        "winrate",
        "avg_moves_left",
        "avg_score",
        "avg_cascades",
        "avg_combo_multiplier",
        "near_miss_rate",
        "distribution_moves_left",
        "difficulty_label",
    }
    assert expected.issubset(report)
    assert sum(report["distribution_moves_left"].values()) == 20
    assert 0 <= report["winrate"] <= 100
    assert difficulty_label(report["winrate"]) == report["difficulty_label"]


def test_deterministic_seed():
    config = {"rows": 6, "cols": 6, "max_moves": 10, "target_score": 500, "blocker_ratio": 0.1}
    first = run_monte_carlo(config, num_games=15, strategy="greedy", seed=42)
    second = run_monte_carlo(config, num_games=15, strategy="greedy", seed=42)
    assert first == second


def test_cli_export(tmp_path):
    output = tmp_path / "report.json"
    exit_code = main(
        [
            "--games",
            "10",
            "--colors",
            "5",
            "--moves",
            "10",
            "--target",
            "500",
            "--seed",
            "3",
            "--export",
            str(output),
            "--quiet",
        ]
    )
    assert exit_code == 0
    assert output.exists()
    assert "winrate" in json.loads(output.read_text(encoding="utf-8"))
