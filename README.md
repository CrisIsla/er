# ERdoc Playground

<h4 align="center">
  <a href="https://erdoc.dcc.uchile.cl/">ERdoc Playground</a> |
  <a href="https://erdoc.dcc.uchile.cl/docs">Documentation</a>
</h4>

ERdoc is a markup language for creating Entity-Relationship models through text (ER documents). The Playground is a web-based tool to visualize ER documents as ER diagrams using common notations.
![site](https://github.com/matias-lg/er/assets/76626234/211b5c08-9884-4ded-98f2-b5d9f6120eb8)
Get started with the syntax by reading the documentation.

## Set up the project

To install the project locally follow these steps:

### Clone the project

```bash
git clone https://github.com/matias-lg/er
```

### Install dependencies

```bash
npm install
```

### Build the ERdoc parser

```bash
npm run build:parser
```

### Run the test suite:

```bash
npm test
```

### Start the server in dev mode:

```bash
npm run dev
```

Now you can open http://localhost:4000 and the web app should be up and running.

## Run in production

### Locally

#### Make sure all tests pass and there's no lint errors

```bash
npm run test && npm run lint
```

#### Build the Next.js app

```bash
npm run build:next
```

#### Start the Node.js server

```
npm run start
```

### With Docker

1. [Install Docker](https://docs.docker.com/get-docker/) on your machine.
2. Put a `JWT_SECRET` in a `.env` file (it signs the accounts' sessions).
3. Start the app and its database: `docker compose up -d --build`.

The playground is then at `http://localhost:3000`. The database keeps its data
in the `mongo-data` volume. To run the app's image on its own, without the
database, `docker build -t er-docker .` and `docker run -p 3000:3000 er-docker`
still work; the accounts need `MONGO_URI` then.

### Deploy to remote server with pm2

First make sure to add your credentials in a `.env` file.

#### Install pm2

```bash
npm install pm2 -g
```

#### Setup remote

```bash
pm2 deploy pm2.config.js production setup
```

#### Deploy

```bash
pm2 deploy pm2.config.js production
```

## Credits

ERdoc Playground has been developed at the Department of Computer Science of
Universidad de Chile, as the graduation projects of:

- [Matías López](https://github.com/matias-lg) (2024), who developed the ERdoc
  language and the Playground.
- [Kathleen Köhler](https://github.com/kathleenkohler) (2025), who added user
  accounts, diagrams that are saved on the server and shared with a link, and
  real-time collaborative editing.
- [Cristóbal Isla](https://github.com/CrisIsla) (2026), who redesigned the
  automatic layout and the manual editing of the diagrams: a new layout
  algorithm, alignment and spacing guides, undo, and options to hide the
  attributes and to mark where elements overlap.
