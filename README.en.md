# HandsLab

[Русская версия](README.md) (full guide: setup without Docker, configuration, backup, deployment, troubleshooting)

**Hands-on STEM experiments in the browser for students aged 8–15.** A student makes a prediction, runs an experiment, changes parameters, records an observation and answers a quiz. A teacher assigns work and comments on the results.

The MVP has 12 experiments. Two are fully digital; the rest use common household materials. The interface and content are in Russian.

## Features

- **Robot programming lab:** a small teaching language with movement, turns, loops and conditions, run in full or step by step.
- **Virtual bridge lab:** change span, width, layers, load and beam position, and see deflection, stress and the load limit. It is a teaching model, not a structural engineering tool.
- **Student workspace:** personal journal, class assignments, photo and video evidence, teacher comments.
- **Teacher workspace:** classes with invite codes, assignments, results, lesson plans and a demo mode.
- **Guest mode:** progress moves to the account after sign-up.

The server parses and re-runs the digital labs itself instead of trusting results from the browser. Student programs are never executed as Python or JavaScript.

## Stack

React 18, TypeScript and Vite; Python 3.13 and FastAPI; PostgreSQL with SQLAlchemy and Alembic. Tests use Vitest and pytest, and GitHub Actions also builds and checks the Docker image.

## Quick start

You need Git and Docker with Docker Compose.

```sh
git clone https://github.com/Samnambula/HandsLab.git
cd HandsLab
cp .env.example .env
```

Set your own `POSTGRES_PASSWORD` in `.env` (Latin letters and digits only), then run:

```sh
docker compose up --build -d
```

Open http://localhost:8080. API docs are at http://localhost:8080/docs. There are no default accounts: register a teacher and a student to try the full flow.

`docker compose down` stops the app and keeps the data. Adding `-v` deletes it.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues and pull requests in English are welcome.

## License

The code is under the [MIT License](LICENSE). **Images in `public/images/` are not covered by it.** Photo authors, sources and licenses (Creative Commons, public domain and Unsplash) are listed in [`src/data/photos.ts`](src/data/photos.ts). The photos were converted to WebP.
