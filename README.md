# Cyber Patrol

An AI-assisted cyber patrolling platform for the Tamil Nadu Police hackathon problem "Agentic AI for Cyber Patrolling & Digital Intelligence".

It reads the daily NCRP complaint file, finds every website, handle and payment ID in it, checks each website safely, scores the risk with a reason for every point, and prepares a draft Section 79(3)(b) notice once an officer has confirmed the finding. Everything runs on one computer.

![The front page, a 3D street where a torch finds scam sites](docs/landing.png)

![A case, with the score, evidence, flags and officer decision](docs/case.png)

![The Overview page, where each building is a checked website and its height is the risk score](docs/overview.png)

## Start it

You need Python 3.11 or newer. [Ollama](https://ollama.com) is optional and adds the local AI.

| Windows | Linux |
|---|---|
| Double-click `start.bat` | `./start.sh` |

The first start installs the Python packages and a private copy of Chromium. The dashboard then opens at http://127.0.0.1:8000.

For the local AI, run `ollama pull gemma4:e2b-it-qat` once. It is a 4.3 GB download and uses about 3.6 GB of memory. On a computer with less to spare, use `qwen3.5:2b`, which needs 2.4 GB but is slower and makes more mistakes in summaries. The app finds the model by itself. Without one, it uses its rules and patterns only, and says so in the sidebar.

To compare models on the sample data, run `python tools/compare_models.py MODEL MODEL` with the names of two installed models.

Options: `--reset` clears stored data, `--port 8080` changes the port, `--real` turns off the practice websites and demo accounts and creates one administrator with a random password.

## Public demo

`render.yaml` deploys a public demo to [Render](https://render.com)'s free plan. It shows results prepared on a laptop (`demo/online`, made by `tools/make_online_data.py`). Login, sign-up, officer decisions, draft notices and exports work. Website checks, uploads and settings are switched off, because anyone can open it.

Render's free plan puts a site to sleep after 15 quiet minutes. The demo sends one small request to its own address every 8 minutes to stay awake (`online.py`), and puts the prepared results back after 30 minutes without a visitor.

## Try it in five minutes

1. Choose **Open the dashboard**, pick the **Officer** practice account, log in and choose **Load sample complaints**. The 14 complaints are made up.
2. Watch the queue in the sidebar while the agent works through the sites.
3. Open **growfast-invest.test**. Look at the deposit page, the QR code and the **Agent log**.
4. Confirm the red flags, save a decision, and draft the notice.
5. On **Overview**, choose **Simulate a site change**. The site swaps its server and UPI ID, and **Alerts** shows what changed.
6. Open **Network** to see which sites share a server or UPI ID.

The practice websites are served by the app itself under `.test` and `.example`, names that never exist on the internet. Their registration and hosting details are simulated and labelled that way. Any real address you add is looked up live.

## How a case moves through the app

```
Complaint file -> identifiers -> our records -> domain, DNS, hosting, SSL
   -> safe browser visit (the agent picks the next page) -> payment details -> linked sites
   -> red flags and score -> suggested category -> OFFICER DECIDES -> draft notice -> monitoring
```

| Requirement | Where |
|---|---|
| a, b. Read NCRP data, extract indicators | `importer.py`, `extract.py`, `llm.py` |
| c, f. Compare with records, look-alikes, blacklists | `intel.py` |
| d, n. Safe page visit, screenshots, hashed evidence | `capture.py` |
| e. Registration, DNS, hosting, SSL | `netintel.py` |
| g, h. Payment methods and payment risk | `payments.py`, `risk.py` |
| i, j. Red flags and scoring | `risk.py`, `config/rules.yaml` |
| k. Website and fraud type | `classify.py` |
| l. Officer verification | `main.py`, dashboard |
| m. Linked infrastructure | `correlate.py` |
| o. Draft notices in DOCX and PDF | `notices.py`, `config/notices.yaml` |
| p. Monitoring, alerts, CSV and XLSX export | `monitor.py`, `export.py` |

The Python files are in `backend/app`. The dashboard is in `frontend`.

## How the score works

Each rule has a weight from 0 to 100. Two numbers are shown:

- **Weighted risk score**: `100 x (1 - (1 - w1/100) x (1 - w2/100) x ...)` over the flags raised. A strong flag counts more than several weak ones, more flags always raise the score, and it never passes 100. This sets the risk level.
- **Red-flag percentage**: weight of the flags raised, divided by the weight of every check that could be made.

A check that can't be made, such as page content on a site that is down, counts neither way. If no page could be opened and little else is known, the site is marked **Unclear**, not Low. An officer can reject a flag, and the score updates. Weights, thresholds, wording rules, categories and blacklist sources are edited in **Settings** by an administrator.

The local AI never sets a score. It reads complaints, suggests a category and helps choose which page to open. Any value it reports that is not in the source text is dropped. It can change the category the rules chose only for a risky site it could read, when the rules are unsure, and when it quotes words that are really on the page.

## Safety and evidence

- The browser sends only read requests. Form submissions and payments are blocked at the network level. Downloads, pop-ups and private network addresses are blocked too.
- Every screenshot, page source and QR image is stored with its SHA-256 hash. **Verify evidence** checks them again, and a notice can't be drafted from evidence that has changed.
- A notice needs a confirmed category and at least one confirmed flag. The app never sends it.
- The complainant's own contact details are left out of the identifier list.
- Actions go into an activity log in which each entry hashes the one before, so later edits show.
- The dashboard opens only after logging in, and opening the login page ends any earlier session. Anyone can sign up as an analyst. With `--real`, an administrator must approve the account first, in **Settings**, **Accounts**. Passwords are stored as salted hashes.
- There are three roles: analysts investigate and review, officers also draft notices, administrators also change settings.

## Limits

- Notices are drafts. The legal references in `config/notices.yaml` need checking by a legal officer. Notices must be issued by an officer authorised for that purpose.
- Many real scam sites block automated visits. The app records the reason and doesn't try to get around it.
- Text inside images is not read, apart from QR codes.
- Historical DNS needs a paid source. The app builds its own history from its repeat checks.
- The blacklist starts empty. Upload the unit's list, or turn on a feed, in **Settings**.
- Files are protected by hashes and sign-in, not encryption. Use disk encryption on the computer that runs it.

## Develop

```
python -m pytest            # backend tests, including real browser runs against the practice sites
cd frontend && npm install && npm run build   # rebuild the dashboard
python demo/make_sample.py  # rebuild the sample complaint file
```

## Design

The front page is a flight through the real Chennai at sunrise. Scrolling flies from the Ripon Building and Chennai Central, over the Cooum and Anna Salai, past Chepauk and police headquarters, to the lighthouse on the Marina. Made-up web addresses hang over the streets, and the cursor is a torch that catches the scam sites. A small map shows where you are, and its slider moves the sun.

- **Languages:** a button at the top right of every page switches the app between English and Tamil and remembers the choice. The Tamil text is in `frontend/src/lang/ta.js`, listed by its English. Complaints, web addresses, captured evidence, text written by the AI and the notice files stay in their original words.
- **Map:** the roads, rivers, coast, beach and 2,720 building outlines are from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, Open Database License), as packaged by the [Overture Maps Foundation](https://overturemaps.org). Where OpenStreetMap has gaps, 3,177 more outlines come from Google Open Buildings and Microsoft Building Footprints, which trace satellite photos. The map holds a height or floor count for 170 buildings; the others are estimated from the outline. Six landmarks (Ripon Building, Chennai Central, LIC Building, Chepauk, police headquarters, lighthouse) are modelled by hand on their real spots in `landmarks.js`, using published heights and lengths where we found them; the finer details are approximate. They assemble themselves, with cranes and scaffolding, as the flight reaches them, and the score tower at Chepauk gains a floor for every five points of risk.
- **Photographs:** the ground and roofs take their colour from a real satellite picture of Chennai (contains modified Copernicus Sentinel data, 20 November 2026). Trees stand where that picture shows leaves. Close-up surfaces and three of the four tree kinds are scans from [Poly Haven](https://polyhaven.com) (CC0). Wall colours, windows and balconies are not records of the real buildings. `tools/map` rebuilds the files.
- **Light:** `sky.js` works out where the sun stands over Chennai at each minute of 27 December and how the air scatters its light. The sky, haze, shadows, windows and sea all use that result.

Inside, the Overview draws the real cases as the same city, where height is the risk score and light is the risk level. Every page shares one background and palette.

The 3D uses [three.js](https://threejs.org), packed with the app, so nothing is loaded from the internet. On a computer without 3D, the front page keeps its text and controls and the Overview shows a flat skyline. The counting numbers, decoding addresses, spotlight rows and magnifier are written for this app and take their ideas from [React Bits](https://reactbits.dev). Lettering is Anek (Latin and Tamil) and Public Sans. Animations calm down when the computer is set to reduce motion.
