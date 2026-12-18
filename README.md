# Reno

A home renovation and DIY planner that runs in your browser. Each person runs their own private copy on their own Vercel account.

- **Floor plans with measurements.** Draw rooms, walls, doors and windows. Every wall shows its length, and you can type exact sizes.
- **Flooring layouts.** Pick LVP, laminate, hardwood, tile or carpet, then choose the direction, stagger and start point. Reno draws every plank or tile in the room. It counts pieces and boxes, sizes the first and last rows, and gives a row-by-row cut list.
- **Trim and paint.** Add crown molding, baseboard, shoe molding or chair rail to any room, skipping doors or walls. Reno works out the stick counts. Paint is estimated by area and coats.
- **Furniture and fixtures.** Sofas, beds, tables, appliances, cabinets, toilets, tubs and more. Drag to move, pull the handles to stretch, rotate, and add notes and prices.
- **Locks.** Lock the walls, the furniture, or a single item so it can't be moved by accident. Locked items can still be selected.
- **Links and shopping.** Attach YouTube videos, guides and store pages to any room, item or material. One-click searches for Home Depot, Lowe's and Amazon. The shopping list totals everything with tax, and exports to CSV or prints.
- **Woodworking and DIY designer.** A 2D/3D CAD for builds such as shelves, benches and garden beds. Top, front and side views plus a 3D view. The cut list and the board and sheet cutting diagrams account for the saw kerf.
- **Imperial or metric**, switchable at any time.
- **Light and dark mode.** The sun/moon button in the top bar switches it. Each browser remembers its own choice, and until you pick one it follows your system setting.
- **Export** to PNG, SVG, print, or a project file for backup.

## Get your own copy

Each person deploys their own copy. Nothing is shared between copies: your projects live in a private storage area in your Vercel account, and only someone who knows your password can open them.

### 1. Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAviSplash%2FReno&project-name=reno&repository-name=reno&env=APP_PASSWORD&envDescription=The%20password%20you%20will%20type%20to%20open%20your%20copy%20of%20Reno.%20Pick%20a%20long%20one.&envLink=https%3A%2F%2Fgithub.com%2FAviSplash%2FReno%232-pick-a-password&stores=%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

Click the button and sign in to Vercel (or create a free account). Vercel copies this code to a new repository in your own GitHub account and sets up a project for it.

### 2. Pick a password

Vercel asks for `APP_PASSWORD`. This is the password you will type to open Reno, so pick a long one. Until it is set, the deployed app stays locked.

### 3. Storage

The button also creates a **private Blob store** and connects it, so your projects sync between your phone, tablet and computer.

If the store wasn't created, or you skipped it:

1. In your Vercel project, open **Storage** and choose **Create Database**, then **Blob**.
2. Choose **Private** access and connect the store to the project.
3. Redeploy (**Deployments**, then **⋯**, then **Redeploy**).

Without a store, Reno still works, but projects are saved only in the browser you are using. A badge at the top of the home page says **Cloud sync on** or **This browser only**.

If you made projects before connecting storage, the home page offers **Move to cloud storage**, which uploads them. Browser-only projects belong to the exact web address you used, so open the same address you made them on. Each deployment has its own `reno-xxxxxxxxx-….vercel.app` link that keeps the settings it was built with. Use your project's main address (Vercel shows it under **Domains**).

### Changing the password

Change `APP_PASSWORD` in **Settings → Environment Variables**, then redeploy. Every device is signed out and has to sign in with the new password.

### Getting updates

Your copy is your own repository and does not update by itself. To pick up changes from this repository, pull them into your copy on GitHub. Vercel redeploys automatically when your repository changes.

## Using it

From the home page, create a **floor plan** (blank or the sample house), a **woodworking project** (blank, bookshelf, workbench or raised garden bed), or import a project file.

### Floor plan editor

| Key | Tool |
| --- | --- |
| V | Select / move |
| H (or hold Space) | Pan |
| R | Room (rectangle) |
| P | Room (any shape) |
| W | Free wall |
| D / N | Door / window |
| F | Furniture & fixtures |
| T | Note |
| M | Measure |

- While drawing, type a length (for example `12'6"` or `3.5m`) and press Enter to place the next point exactly.
- Hold **Shift** to snap to 45°, and **Alt** to turn snapping off.
- **Ctrl+Z / Ctrl+Y**: undo and redo. **Ctrl+D**: duplicate. **Ctrl+C / Ctrl+V**: copy and paste. **Delete**: delete.
- **Arrow keys** nudge by 1" (hold Shift for 1 ft). **[ ]** rotate, **L** lock or unlock, **0** fit to screen, **?** help.
- Select a room to set its flooring, trim and paint in the panel on the right. The **Materials** tab holds the products, prices and store links. Save the ones you reuse to **My library**.

### Woodworking designer

- **+ Board** and **+ Panel** add a part cut from that lumber or sheet good.
- Drag parts in any view and pull the blue handles to resize. Click a part in 3D to select it.
- The panel on the right sets exact sizes, position, which way the thickness runs, tilt and repeats (slats, shelves, legs).
- **Cut list** shows every part, plus diagrams of how to cut each board and sheet. **Shopping list** counts what to buy.
- **Ctrl+C / Ctrl+V** (**Cmd+C / Cmd+V** on a Mac) copy and paste parts, in any view including 3D. Paste works between projects too, and brings along any lumber or sheet goods the other project doesn't have. **Ctrl+X** cuts.
- Other shortcuts: **arrows** nudge, **L** lock, **B** add a board, **Ctrl+D** duplicate, **Delete**, **0** fit, **?** help.

### Backups

Projects save automatically a moment after each change. A badge at the top shows whether the latest change is saved. If you edit on two devices at once, Reno asks which version to keep and never overwrites silently. Use **Export → Project file** (or the download icon on the home page) to keep your own backups.

## Development

```bash
npm install
```

```bash
npm run dev
```

Locally, no password is needed and projects are kept in the browser. To try the password or cloud storage locally, copy `.env.example` to `.env.local` and fill it in. You can pull your project's real values with `vercel env pull`.

```bash
npm test
```

```bash
npm run typecheck
```

Built with Next.js, React, Tailwind, zustand and three.js. All measurements are stored in inches and converted for display. The layout and packing math lives in `src/lib` and is covered by the tests.
