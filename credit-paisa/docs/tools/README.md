# Rebuilding the layout walkthrough

`docs/layout-walkthrough.html` is generated, not hand-written: real screenshots of the running app
and console, embedded in one self-contained file. Re-run this after a UI change so the document
does not drift from the product.

Needs Node with Playwright and Chromium, and Python with Pillow.

```bash
# 1. the three servers the shots are taken against
cd backend && .venv/bin/uvicorn app.main:app --port 8000 &
cd admin   && npm run build && npx vite preview --port 4173 --strictPort &
cd mobile  && npx expo export --platform web --output-dir dist \
           && python3 ../docs/tools/spa_server.py dist 8081 &

# 2. the screenshots
cd docs/tools
node walkthrough.js  ./shots-app            # the customer app, 390x844, the whole journey
node admin-shots.js  ./shots-admin login /=overview /applications=applications …
ADMIN_EMAIL=tele1@creditpaisa.example node admin-shots.js ./shots-admin /my-calls=mycalls
node track-shots.js  ./shots-app <phone> <application-id>   # the lender-tracking screens

# 3. shrink them, then build the document
python3 optimise.py ./shots-app ./shots-admin ./opt
python3 build_doc.py ./opt ../layout-walkthrough.html
```

`build_doc.py` holds the prose as well as the layout: each `step(...)` call is one numbered
section, `phone(...)` and `wide(...)` place a figure, and the image names are the screenshot file
names with an `m-` prefix for the app. If a step's screenshot is missing the build fails loudly
rather than producing a document with a hole in it.

`track-shots.js` needs a customer who has pending lender steps: take any application that reached a
lender, add the links in **Admin → the application → Lender journey → Add or update links**, then
pass that customer's phone and the application id.
