# Caderno de Receitas (Variante A — Caderno Editorial)

Aplicação fullstack privada para armazenar suas receitas, controlar sua despensa e utensílios em casa e organizar listas de compras avulsas ou modelos recorrentes.

- **Frontend:** TypeScript, HTML5 e CSS3 (Vite, tema claro editorial)
- **Backend:** FastAPI (Python Serverless na Vercel em `api/index.py`)
- **Banco de Dados:** NeonDB (PostgreSQL com `psycopg2`)
- **Armazenamento de Fotos:** Cloudflare R2 (bucket privado com upload direto via Presigned PUT e leitura via Presigned GET)

---

## Funcionalidades Incluídas

1. **Receitas & Modo Cozinha:** Catálogo obrigatório de ingredientes/utensílios, checkmarks dos passos, marcador **"Estou aqui"**, auto-save com debounce de 600 ms, trava de tela acesa (`Wake Lock`), fotos pela câmera traseira ou galeria no R2 e geração em 1 clique de lista de compras para itens em falta.
2. **Despensa (Alimentos em Casa):** Gestão completa de produtos alimentícios com status *Em casa / Em falta*, quantidade, local (`Despensa`, `Geladeira`, `Freezer`), validade, edição inline e filtros.
3. **Utensílios de Cozinha:** Inventário de eletrodomésticos e utensílios (Air Fryer, fogão, panelas, etc.) com controle de posse (*Tenho / Não tenho*), estado de conservação, observações e edição inline.
4. **Listas de Compras & Modelos Recorrentes:** Crie modelos reutilizáveis (ex: *Feira Semanal*, *Mercado do Mês*) ou listas avulsas do zero; gere uma nova lista ativa a partir de qualquer modelo em 1 clique; visualize, edite, atualize, desmarque ou apague qualquer lista (incluindo modelos recorrentes) e envie os itens comprados de volta para o estoque da despensa.

---

## 1. Variáveis de Ambiente

```bash
cp .env.example .env
python3 backend/hash_password.py
python3 -c "import secrets; print(secrets.token_hex(32))"
```

---

## 2. Criar ou Atualizar as Tabelas no NeonDB

O `schema.sql` usa `CREATE TABLE IF NOT EXISTS` e `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, portanto é seguro rodar novamente mesmo se você já tiver criado as tabelas anteriores:

```bash
python3 -m pip install -r requirements.txt
python3 backend/init_db.py
```

---

## 3. Rodar Localmente

Terminal 1 (FastAPI):
```bash
uvicorn api.index:app --reload --port 8000
```

Terminal 2 (Frontend Vite + TypeScript):
```bash
npm install
npm run dev
```

Acesse `http://localhost:5173`.
