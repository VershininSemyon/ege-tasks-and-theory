# Банк задач и теории ЕГЭ (Школково)

Статический сайт с банком задач и теоретическими материалами для подготовки к ЕГЭ.
Собранные данные лежат в `site/`, поэтому для публикации не требуется сервер или сборка.

## Структура

- `collect_tasks.py`, `collect_theory.py` — скрипты сбора исходных данных со Школково.
  Требуют токен (`SHKOLKOVO_TOKEN` или файл `.shkolkovo_token`, в git не попадает).
- `site/build_tasks.py`, `site/build_theory.py` — превращают исходные JSON в статические JS-файлы.
- `site/sort_tasks.py`, `site/sort_theory.py` — сортировка разделов.
- `site/` — готовый сайт: `tasks.html` (банк задач), `theory.html` (теория), `index.html` (редирект).
  Данные разбиты на файлы `site/tasks/**` и `site/theory/**` и подгружаются по мере навигации.

Исходные большие JSON (`shkolkovo_tasks.json`, `shkolkovo_theory.json` и др.) в git не
хранятся — они исключены через `.gitignore`.

## Локальный запуск

```bash
python3 -m http.server 8000 --directory site
# открыть http://localhost:8000/tasks.html
```

## Деплой на Render

В корне есть `render.yaml` (Blueprint):

- тип: статический сайт (`runtime: static`);
- публикуемая директория: `site`;
- сборка не нужна; при каждом пуше в `main` Render передеплоит сайт.

Вариант через UI: **New → Static Site**, подключить репозиторий,
Build Command оставить пустым, Publish Directory — `site`.

Вариант через Blueprint: **New → Blueprint**, выбрать репозиторий — Render прочитает `render.yaml`.
