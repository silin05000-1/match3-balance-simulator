# Match-3 Balance Simulator

[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-blue.svg)](https://www.python.org/)
[![Tests: 10 passed](https://img.shields.io/badge/tests-10%20passed-brightgreen.svg)](#tests)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![GitHub Pages](https://img.shields.io/badge/demo-GitHub%20Pages-6ee7b7.svg)](https://silin05000-1.github.io/match3-balance-simulator/)

Пет-проект для портфолио **Junior Game Designer**: симулятор баланса уровней «три в ряд».  
Помогает отвечать на вопрос геймдизайнера: *«Слишком легко, слишком тяжело или есть неприятный скачок сложности?»* — до ручного плейтеста.

Есть два интерфейса к одной модели:

1. **Python-движок** — чистый Python без тяжёлых зависимостей, Monte Carlo, CLI и JSON-отчёты.
2. **Веб-дашборд** — автономная страница на HTML/CSS/JS для GitHub Pages с интерактивными параметрами и аналитикой.

---

## Зачем это в портфолио

- Показывает **системное мышление**: не просто «сделать игру», а измерить баланс уровня.
- Демонстрирует понимание **match-3 механик**: совпадения 3/4/5, L/T-формы, спецфишки, каскады, блокеры.
- Демонстрирует **A/B-сравнение стратегий**: `greedy` против `random` baseline.
- Даёт конкретные **метрики геймдизайна**: winrate, остаток ходов, near-miss, комбо-множитель, распределение результатов.
- Готов к показыванию работодателю: публичный репозиторий + демо на GitHub Pages + тесты.

---

## Что умеет движок

- Настраиваемое поле: `rows`, `cols` (по умолчанию `8×8`), число цветов `num_colors` (4–6).
- Лимит ходов `max_moves` и цель уровня:
  - `target_score` — набрать целевой счёт;
  - `target_color` + `target_color_count` — собрать N фишек целевого цвета.
- Блокеры: `blocker_ratio` от `0.0` до `0.3`.
- Полная логика совпадений:
  - горизонтальные и вертикальные линии из 3, 4 и 5 фишек;
  - L-/T-формы через объединение пересекающихся линий;
  - каскады после падения и refill с комбо-множителем.
- Спецфишки:
  - **линейная ракета** за 4 в ряд;
  - **бомба** за L/T-форму;
  - **радужный шар** за 5 в ряд;
  - активация спецфишек при совпадении и отдельная активация радуги при свапе.
- Два агента игрока:
  - `greedy` — выбирает ход с максимальным мгновенным весом: спецфишки, длина линии, каскады внизу поля;
  - `random` — случайный валидный ход как baseline для сравнения.
- Воспроизводимость через `seed`.
- `run_monte_carlo(config, num_games=500, strategy="greedy")` возвращает словарь метрик.

---

## Быстрый старт

### 1. Установка

```bash
git clone https://github.com/silin05000-1/match3-balance-simulator.git
cd match3-balance-simulator
python3 -m venv .venv
source .venv/bin/activate        # Termux/Linux/macOS
pip install -e '.[dev]'
```

### 2. Тесты

```bash
pytest -q
```

Ожидаемый результат: `10 passed`.

### 3. CLI: отчёт по балансу

```bash
python -m engine.simulator \
  --games 500 \
  --colors 5 \
  --moves 20 \
  --target 1200 \
  --strategy greedy \
  --seed 42 \
  --export results.json
```

Без `--export` отчёт печатается в stdout. Флаг `--quiet` подавляет печать.

Пример других запусков:

```bash
# Сравнение с baseline
python -m engine.simulator --games 500 --strategy random --seed 42

# Цель — собрать 30 фишек цвета 2, 10% блокеров
python -m engine.simulator \
  --games 500 --colors 6 --moves 18 \
  --target-color 2 --target-count 30 \
  --blockers 0.1 --export boss_report.json
```

Пример короткого отчёта:

```json
{
  "games": 500,
  "strategy": "greedy",
  "winrate": 90.8,
  "avg_moves_left": 10.9,
  "avg_score": 1420.5,
  "avg_cascades": 11.4,
  "avg_combo_multiplier": 3.6,
  "near_miss_rate": 1.2,
  "difficulty_label": "Too Easy"
}
```

---

## Метрики и интерпретация

| Метрика | Что показывает | Как читать |
|---|---|---|
| `winrate` | доля выигранных симуляций | >75% — слишком легко; 35–75% — баланс; 15–34% — сложно; <15% — спайк/paywall |
| `avg_moves_left` | средний остаток ходов | чем выше, тем свободнее уровень |
| `avg_score` | средний набранный счёт | проверка, что цель достижима |
| `avg_cascades` | среднее число каскадов за игру | косвенная мера «динамики» поля |
| `avg_combo_multiplier` | средний максимальный множитель комбо | насколько часто каскады дают большие бонусы |
| `near_miss_rate` | доля поражений с остатком 1–2 хода | самый важный сигнал о «обидных» проигрышах |
| `distribution_moves_left` | гистограмма остатка ходов | позволяет увидеть хвосты распределения, а не только среднее |
| `distribution_wins_left` / `distribution_losses_left` | победы и поражения по каждому остатку ходов | используется в графике дашборда |

Шкала сложности совпадает в Python и JS: `Too Easy`, `Balanced`, `Hard`, `Paywall / Spike`.

---

## Использование как библиотеки

```python
from engine.simulator import run_monte_carlo

report = run_monte_carlo(
    {
        "rows": 8,
        "cols": 8,
        "num_colors": 5,
        "max_moves": 20,
        "target_score": 1200,
        "target_color": None,
        "target_color_count": None,
        "blocker_ratio": 0.05,
    },
    num_games=500,
    strategy="greedy",
    seed=42,
)

print(report["winrate"], report["difficulty_label"])
print(report["distribution_moves_left"])
```

---

## Веб-дашборд

Демо: **[silin05000-1.github.io/match3-balance-simulator](https://silin05000-1.github.io/match3-balance-simulator/)**

Дашборд полностью автономный: без backend, без CDN, без сборки.  
Файлы лежат в [`docs/`](docs/) — это стандартный источник GitHub Pages.

### Как включить GitHub Pages

1. Откройте репозиторий на GitHub.
2. **Settings → Pages**.
3. **Build and deployment**:
   - Source: **Deploy from a branch**;
   - Branch: `main`;
   - Folder: **/docs**.
4. Save. Через несколько секунд страница будет доступна по адресу выше.

### Что есть в интерфейсе

- пресеты «Туториал ур. 1», «Стандартный ур. 15», «Сложный босс ур. 30»;
- выбор размера поля 6×6…9×9, числа цветов, лимита ходов, доли блокеров;
- цель по счёту или по сбору фишек нужного цвета;
- стратегии `greedy` / `random`, число симуляций 100–1000, seed;
- KPI-карточки: Winrate, остаток ходов, комбо-множитель, near-miss;
- вердикт сложности цветным бейджем;
- canvas-гистограмма с подсветкой near-miss;
- финальное состояние доски как мини-демо.

Быстрый батч-расчёт выполняется в браузере: 300–500 прогонов обычно укладываются в ~300 мс после прогрева JIT, 1000 — около 0,3–0,5 с.

---

## Структура проекта

```text
match3-balance-simulator/
├── engine/
│   ├── __init__.py
│   └── simulator.py          # ядро: board, match-3, каскады, агенты, Monte Carlo, CLI
├── tests/
│   └── test_simulator.py     # 10 pytest-тестов
├── docs/
│   ├── index.html            # дашборд GitHub Pages
│   ├── style.css             # тёмная адаптивная тема
│   ├── app.js                # JS-порт той же модели + UI
│   └── .nojekyll
├── pyproject.toml            # метаданные, dev-зависимости, pytest config
├── LICENSE                   # MIT
└── README.md
```

---

## Tests

<a id="tests"></a>

Покрытые сценарии:

1. совпадения из 3, 4 и 5 фишек;
2. L-/T-форма создаёт бомбу;
3. локальный поиск матчей после свапа;
4. каскады останавливаются по лимиту;
5. спавн и активация спецфишки;
6. радужный свап очищает целевой цвет;
7. гравитация не проходит через блокер;
8. метрики Monte Carlo и шкала сложности;
9. воспроизводимость по seed;
10. CLI-экспорт в JSON.

```bash
pytest -q
```

---

## Что сказать на интервью

> Я сделал симулятор баланса match-3 уровней. Он генерирует поле, ищет линии 3/4/5 и L/T-формы, считает каскады, создаёт и активирует спецфишки, затем прогоняет уровень сотнями симуляций двумя стратегиями игрока. На выходе — winrate, остаток ходов, near-miss и вердикт сложности. Отдельно сделал веб-дашборд на GitHub Pages, чтобы геймдизайнер мог менять параметры уровень и сразу видеть кривую сложности.

---

## License

MIT — см. [LICENSE](LICENSE).
