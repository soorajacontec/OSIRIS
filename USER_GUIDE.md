# O.S.I.R.I.S — User Guide

**Modules & Operating Procedures** · Operations Support Incident Resolution Information System · Prepared for end users

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Osiris — IT Consumables Inventory](#2-osiris--it-consumables-inventory)
3. [AssetCare — Asset Register & Service](#3-assetcare--asset-register--service)
4. [KeyVault — Software & License Keys](#4-keyvault--software--license-keys)
5. [Quotations](#5-quotations)
6. [Purchase Requests](#6-purchase-requests)
7. [Telecom — SIM & Broadband](#7-telecom--sim--broadband)
8. [Work Management](#8-work-management)
9. [Devices](#9-devices)
10. [Renewals](#10-renewals)
11. [Info Library](#11-info-library)
12. [Technical Support](#12-technical-support)
13. [Task Management](#13-task-management)
14. [Archive](#14-archive)
15. [Projects](#15-projects)
16. [Administration (Admin only)](#16-administration-admin-only)
17. [Platform Features (everyone)](#17-platform-features-everyone)
18. [Appendix: Cross-Cutting Workflows](#appendix-cross-cutting-workflows)

---

## 1. Getting Started

### Logging In
Open the application in your browser and sign in with the username and password provided by your IT Administrator. On your first login you will be required to set a new password — choose one that meets the on-screen strength requirements.

### The Master Dashboard
After logging in you land on the Master Dashboard — a cross-module overview showing a card for every module you have access to, a live "Recent Events" feed (filterable by module), a System Summary panel, and a built-in AI Assistant you can ask plain-language questions about counts, reports, or records in any module.

### Navigating Between Modules
Use the sidebar on the left to move between pages within a module, and the module switcher at the top to jump to a different module entirely. Only modules your account has been granted access to will appear.

### What You Can See and Do
Your IT Administrator controls two layers of access for your account:

- **Module Access** — which modules appear in your navigation at all.
- **Permissions** — within a module you have access to, a fine-grained set of rights: View, Create, Edit, Delete, Export, Approve.

If a button or action described in this guide doesn't appear for you, your account most likely doesn't have that specific permission — contact your Administrator.

### Common Conventions Used Throughout
- Fields marked with an asterisk (\*) in this guide are required.
- Every list page has row-level Edit and Delete buttons.
- Every module has an Export Center page — pick the export scope (All / Filtered / Selected), choose which columns to include, and export to Excel (CSV) or PDF.
- Printable documents (letters, permits, certificates, reports) use your organization's logo/watermark/colors as configured centrally by an Administrator under Administration → Templates — you don't need to re-brand each document yourself.

---

## 2. Osiris — IT Consumables Inventory
Tracks stock items (cables, toner, spare parts, etc.), records stock movements, and manages staff requisitions for items.

### Dashboard
Shows Stock Alerts (low/out-of-stock items), an Approved Requests banner for items approved via the requisition workflow, and a Recent Events feed.

### Inventory
The master list of stock items with quantity, minimum stock level, unit, supplier, and status. Filter by category using the chips above the table.

**Add a new item**
1. Click **+ Add Item**.
2. Fill in: Item Name\*, SKU, Category\*, Unit, Current Qty\*, Min Stock\*, Unit Cost (QAR), Supplier, Notes.
3. Click **Save**. The item appears immediately in the Inventory table and, if quantity falls at or below Min Stock, will surface on the Dashboard's Stock Alerts.

### Movements
A running log of Stock In, Issue Out, and Adjustment transactions. Filter by type using the chips.

**Record a movement**
1. Click **+ New Movement**.
2. Select the Item\* and Type\* (In / Out / Adjustment), enter Quantity\*, an optional Reference number, and Notes.
3. Save — the item's quantity in Inventory updates automatically, and the transaction is timestamped to your account.

### Requests
Staff requisitions for stock items, with Pending / Approved / Rejected filter chips.

**Submit a request**
1. Click **+ New Request**.
2. Select the Item\*, Quantity\*, Priority (Low/Medium/High), Required By date, and a Justification.
3. Save. Once an authorized approver processes it, approved requests appear in the Dashboard's Approved Requests banner.

### Suppliers
A shared supplier directory (also used by Quotations). Click **+ Add Supplier** and provide Company Name\*, Contact Person, Email, Phone, Category, and Lead Time (days).

### Reports
Category Breakdown and Top Issued Items tables — printable via the Print button.

---

## 3. AssetCare — Asset Register & Service
Tracks fixed IT assets (laptops, servers, printers…), their service/maintenance history, and formal handover of assets to staff.

### Dashboard
Shows assets due/overdue for service, open service tickets, and recent activity.

### Assets
The asset register: tag, category, brand/model, serial, location, assigned user, warranty, next service date, and status.

**Add an asset**
1. Click **+ Add Asset**.
2. Fill in: Name\*, Asset Tag, Category\*, Type, Brand, Model, Serial Number, Status (Active / Under Maintenance / Retired / Disposed), Location, Department, Assigned To, Purchase Cost, Purchase Date, Warranty Expiry, Next Service Date, Notes.
3. Save.

> **Note:** Deleting an asset also deletes all of its linked service records — you'll be warned before confirming.

### Service Records
The maintenance ticket log for assets, filterable by Open / In Progress / Completed / Cancelled.

**Log a service record**
1. Click **+ New Record**.
2. Select the Asset\* and enter a Reference/Ticket number, Service Type\* (Preventive / Corrective / Inspection / Upgrade / Calibration / Repair / Other), Priority, Status, Scheduled/Started/Completed dates, Next Service Date, Technician, Reported By, Approved By, SLA Hours, Labour Cost, Parts Cost, Downtime, and a Problem Description\*, Work Done, Parts Used, Notes.
3. Save. SLA breach status is calculated automatically from the SLA Hours vs. actual downtime.

### Asset Handover
A formal, multi-signatory document used when transferring one or more assets to an employee.

**Create a handover**
1. Click **+ New Handover**.
2. Fill in Employee Name\*, Employee Code, Division, Branch, Asset Transfer No, Request Ref, Handover Date, Handover By.
3. Add one row per asset being handed over using **+ Add Row** (Particular\*, Asset Code/Serial, Qty, Remarks).
4. Complete the four sign-off fields: Asset-in-Charge, Received By, Verify by Assistant Manager, Approved by IT Manager.
5. Click **Save Handover**, then **Preview PDF** to generate the printable handover letter for signatures.

### Asset Report / Service Reports
Category breakdown, service cost by asset, and an advanced Service Reports page with filters (Service Type, Status, Priority, date range) and a customizable column set — both printable.

---

## 4. KeyVault — Software & License Keys
Central register of software licenses, application catalogue, internal URL/credential vault, and enterprise app licensing.

### Software & Apps
The catalogue of applications your organization uses. Click **+ Add App**: App Name\*, Publisher, Category (OS/Office/Design/Development/Security/Utility/Other), Website, Notes.

### Software Keys
License keys linked to a catalogue app.

**Add a key**
1. Click **+ Add Key**.
2. Select the Software Name\* (from the app catalogue), Version, Category\*, License Key\*, Assigned Machine, Assigned User, Purchase/Expiry Date, Purchase Location, Supplier, Status (Active/Expired/Revoked), Notes.
3. Save. Keys nearing or past expiry surface on the Dashboard.

### Url & Cred
An internal register of URLs and their status. Click **+ Add Entry**: URL\*, Website, Company, Server, Link Up Date, Status (Up/Down), Remarks.

### App License
Enterprise application license tracking. Click **+ Add License**: App Name\*, Location, Branch, Department, Base URL, Bundle ID, Key, UP Date, EXP Date.

---

## 5. Quotations
Manages supplier quotations from request through PO issuance, approval routing, and finance processing.

### Dashboard
Flags POs pending more than 3 days, shows pending approvals, and a recent-activity feed.

### All Quotations
**Create a quotation entry**
1. Click **+ New Entry**.
2. Enter Quote Number\*, Supplier\* (autocompletes against the Suppliers list), Quote Date, Subject, Location.
3. Use the Approval Pending From picker to select one or more approvers from the Users list, and record their Position/Branch/Department.
4. Enter PO Number and PO Created Date once available.
5. Track progress via three independent status fields as the quote moves forward:

| Status field | Values | Meaning |
|---|---|---|
| PO Status | Pending → Approved → Issued → Delivered (or Cancelled) | Internal PO approval/issuance progress |
| Supplier Status | Waiting / Not Send / Send / Rejected / Hold | Where things stand with the supplier |
| Finance Doc Status | Pending / Submitted / Processed / Rejected | Finance department processing |

Changing any of these updates the Dashboard counts and the quote's position in filtered views automatically.

### Users (Approvers)
The pool of people selectable in the Approval Pending From picker. Click **+ New User**: Name\*, Position/Role, Email, Branch, Department. (This is separate from system login accounts under Administration.)

### Suppliers
Shared with Osiris — see [Section 2](#2-osiris--it-consumables-inventory).

---

## 6. Purchase Requests
Tracks purchase requisitions independent of the Quotations workflow, plus company card management and card-linked spend.

### Dashboard
KPI summary, an overdue alert for requests open more than 2 days, and breakdown by status.

### All Requests
**Submit a purchase request**
1. Click **+ New Purchase Init**.
2. Enter PR Number\*, Request Date, Requested By, Department, Item Description\*, Category, Quantity, Estimated Cost (QAR), Supplier, Priority (Low/Medium/High/Critical).
3. Track it through the follow-up status chain: Mail Req → Reminder → No Response / Response → Closed / Completed.
4. Record Approved By, Ticket Reference, Expected Delivery, Received Date, Notes as the request progresses.

### Follow & Check
A general-purpose follow-up tracker (not tied to a specific PR). Click **+ New Entry**: Title\*, Assigned To, Priority, Follow Up Date, Due Date, Status (Pending/In Progress/Done/Cancelled), Description, Notes.

### Card Dashboard
Shows the current purchase balance (with an editable Opening Balance), recent card activity, breakdown by card type, and cards expiring within 3 months.

**Add a company card**
1. Click **+ Add Card**.
2. Enter Card Holder Name\*, Card Type (Visa/Mastercard/Amex/Discover/Other), Bank Name, Last 4 Digits, Credit Limit (QAR), Status, Expiry Month/Year, Department, Assigned To, Notes.

### Card Purchase
The spend log against company cards.

**Log a card purchase**
1. Click **+ Add Purchase**.
2. Enter Vendor\*, Invoice No, Department, Division, Invoice Date (Adding Date is set automatically).
3. Choose Currency (QAR or USD) — the matching amount field enables automatically — and enter the Amount and Notes.

---

## 7. Telecom — SIM & Broadband
Two linked areas: SIM card issuance/lifecycle, and broadband connection management.

### SIM Management
**Issue a SIM**
1. From Active SIM Cards, click **+ Issue SIM**.
2. Enter Customer ID\*, Customer Name\*, Service Number\*, SIM Number, Plan, Add-on Plans, Employee Name/ID, Branch, Department, Issue Date, SR Number, QID, Account, Remarks.
3. Set Status\* — this single field determines which list the SIM appears on:

| Status | Appears under |
|---|---|
| Active | Active SIM Cards |
| Parking | Parking SIM |
| Terminated | Terminated SIM |
| Lost / Duplicate | Lost & Duplicate |
| Re issue | (reissue in progress — remains visible in All SIM Cards) |

All SIM Cards shows every SIM regardless of status, with Export Excel/PDF. SIM Assign lists SIMs with a one-click **Print Letter** button that generates the SIM assignment letter for the employee — no separate data entry needed. Roaming Activation tracks travel roaming requests (Customer/Service No, Plan, Employee, travel dates/location, Nationality, Roaming Pack, Branch, Division, SR Number).

### Broadband Management
**Add a connection**
1. From All/Active Connections, click **+ Add Connection**.
2. Enter Provider\*, Account Number, Connection Type (Fiber/DSL/Cable/Wireless/Leased Line/Other), Plan Name, Download/Upload Speed, IP Address/Type, Location, Branch, Department, Assigned To, ISP Contact, Monthly Cost, Contract Start/End, Installation Date, Router details, Status.

BB Upgradation tracks plan-upgrade requests separately (Current Plan, Upgrade Plan, Activation Date, Status: Pending/Active/Completed/Cancelled) so an upgrade in progress doesn't disturb the live connection record until complete.

---

## 8. Work Management
Tracks field/technical work orders and formal work permits (HSE-style).

### Work Orders
**Create a work order**
1. From Running / Suspended / Closed, click **+ New Work Order**.
2. Enter Work Description\*, Assigned To\*, Approvals reference, Permits reference, Quote/Cost reference, Contact Name/Number/Email, Assigned Date, Due Date, Schedule Time, Notes.
3. Set Current Status\* to Running, Suspend, or Closed — this moves the order between the three list pages.

The Dashboard flags orders past their Due Date and lists everything scheduled for today.

### Work Permits
Filter by Type (Hot Work / Cold Work / Confined Space / Electrical / Working at Height / General) and Status (Active/Expired/Cancelled) using the chips.

**Issue a permit**
1. Click **+ New Permit**.
2. Enter Permit Type\*, Permit Status, Work Status (Open/In Progress/Hold/Stop/Completed), optionally link an existing Work Order, Location\*, Issued To\*, Department, Valid From\*/To\*, Approved By, Issued By, Description of Work, Safety Requirements, Notes.
3. Use **Print List** to generate a printable permit list, or open an individual permit's print option for the permit document itself.

### Work Follow Up
A dedicated follow-up tracker for open work items: Description\*, linked Work Order, Assigned To, Follow Up Date, Due Date, Contact, Status (Pending/In Progress/Done/Cancelled).

### Reports
By Assigned Person and All Work Orders tables — printable and exportable.

---

## 9. Devices
Device inventory (separate from formal Assets), a flagged monitoring subset, and a remote-access credential vault.

### All Devices
**Add a device**
1. Click **+ Add Device**.
2. Enter Device Name\*, Type\* (PC/Laptop/Network Device/Printer/Server/Other), Serial No., IP Address, Status (Active/Maintenance/Retired/Spare), Assigned To, Department, Location, MAC ID, Asset Code, Assigned Date, OS, Remarks, Comments, Notes.

### Monitor Devices
A subset of devices flagged for active monitoring. Adding a device from this page tags it as monitored automatically. Use **Export PDF** to generate a monitoring list.

### Remote & Access
A credential vault for remote-access tools.

**Add a remote access entry**
1. Click **+ New Entry**.
2. Enter Company, Location, PC Name.
3. Choose a Remote Tool — AnyDesk, VNC, TeamViewer, or RustDesk — the matching ID field (e.g. AnyDesk ID, or VNC ID:Port) enables automatically while the others stay disabled.
4. Enter User Name, Credentials/Password, Last Updated Date, Remarks.

### Reports
Devices by Type / by Status, and a Recent Device Activity feed — exportable to Excel and PDF.

---

## 10. Renewals
Tracks anything with a recurring renewal date: software/SaaS licenses, SSL certificates, domains, warranties, AMCs, internet contracts, cloud services, and vehicle GPS tracking (Ctraac).

### Dashboard
Highlights everything due within 45 days, breaks down by status and type, and shows a dedicated widget for Ctraac (vehicle GPS) renewals coming due.

### Pending
**Add a renewal**
1. Click **+ Add Renewal**.
2. Enter License/Service Name\*, Type (Software/SaaS/SSL Cert/Domain/Hardware Warranty/AMC/Internet Contract/Cloud Service/Other), Vendor/Provider, Assigned To, Department, Branch, Start Date, Due Date\*, Reminder (days before — default 45), Cost (QAR), Status.
3. Filter the Pending list by due-date window: Overdue / 7 / 30 / 45 / 90 days.

### Not Renewing
Items explicitly marked Not Renewing — these are excluded from the renewal alert banners.

### Ctraac Renewals (Vehicle GPS)
A specialized renewal type for vehicle tracking devices, reached via "View All →" from the Dashboard. Click **+ Add Ctraac Renewal**: Vehicle\*, GPS ID, SIM Number, Connection, Department, Number, Reference, Status, Amount (QAR), Activated Date, Remaining Renewal Date\*, Notes.

---

## 11. Info Library
A reference library: internal SIM number records, and the Works Library archive of completed projects with attached documents.

### SIM Library
A registry of internal service numbers, distinct from the Telecom SIM records.

**Add a service number**
1. Click **+ Add Service Number**.
2. Choose the Service Number\* from the dropdown (pulled from existing SIM records) — this auto-fills related fields where available.
3. Complete Showroom, Department, Employee, EMP ID, Plan, Operator, Amount, Last User, Change Date, Activated Date, Status (Active/Inactive/Suspended), Notes.

### Works Library
An archive of completed IT projects/works, each with optional PDF attachments.

**Add a completed work**
1. Click **+ Add Completed Work**.
2. Enter Work Details\*, Ticket, Quote Number, PO Number, Supplier, Client, Status (Completed/In Progress/Pending/On Hold), Project Short Note, Remarks.
3. Under Attach PDF(s), select one or more PDF files — each is automatically compressed and stored, up to 20MB per file, with multiple files supported per record.
4. Save.

**Print a completed work record**
1. Click the **Print** button on any record.
2. A PDF opens containing a formatted cover page with all the record's details, followed by every attached document merged in — ready to print or save. The look of the cover page (logo, colors, header/footer text) follows the Works Library template set under Administration → Templates.

**Managing attachments**
When editing a record you can remove any individual attached file, or add further files — existing attachments are never replaced by new uploads, only added to.

---

## 12. Technical Support
Help-desk ticketing and reminders.

### Support Tickets
Filter by Open / In Progress / Resolved / Closed.

**Raise a ticket**
1. Click **+ Raise Ticket**.
2. Enter Subject\*, Category\* (Hardware/Software/Network/Access/Email/Other), Priority\* (Low/Medium/High/Critical), Description\*, Requested By\*, Contact Number, Requested Through (Verbal/Telecom/Mail/Com Chat/Ticket), Department, Location, Assigned To.
3. As the ticket progresses, update Status and add Resolution Notes.

### Reminders
Filter by All / Pending / Overdue / Done. Click **+ Add Reminder**: Title\*, Notes, Remind Date\*, Time, Priority, Ticket Reference, Assigned To.

### Reports
Tickets by Category, Tickets by Technician, and Performance Metrics — exportable.

---

## 13. Task Management
Daily/weekly/monthly recurring and one-off task scheduling.

### Task Scheduler
**Create a task**
1. Click **+ Schedule Task** (or **+ New Task** from the Dashboard).
2. Enter Task Title\*, Task Type\* (Daily/Weekly/Monthly), Priority, Due Date, Assigned To, Department, Description, Remarks.
3. Choose a Repeat setting — No Repeat, Daily, Weekly, or Monthly. Selecting a repeating cadence reveals a Repeat Days picker to fine-tune which days it recurs on.

**Completing or rejecting a task**
1. Open the task and choose **Mark as Done** or **Reject**.
2. Optionally add Remarks explaining the outcome, then confirm — this is a separate confirmation step from editing the task's other details.

### Daily / Weekly / Monthly Tasks
These pages are the history of Done/Rejected tasks for each cadence, filterable by Done / Rejected / All.

### Pending Tasks
All outstanding tasks across every cadence, filterable by type.

---

## 14. Archive
End-of-life IT equipment tracking: items pending dismantling, retired tape drives, retired hard disks, and miscellaneous items.

### Dismantling Items
Filter by Pending / In Progress / Completed / Disposed.

**Add an item**
1. Click **+ Add Item**.
2. Enter Item Name\*, Category (Hardware/Electronics/Networking/Furniture/Equipment/Other), Condition (Good/Fair/Poor/Scrap), Location, Assigned To, Dismantle Date, Status, Barcode, Serial Number, Asset Code, Manufacturer, Description, Reason for Dismantling, Notes.

### Tape Drive
Filter by Active / In Use / Stored / Damaged / Disposed. Click **+ Add Tape Drive**: Label\*, Tape Type (LTO/LTO-5…9/DAT/DDS/DLT/Other), Capacity, Barcode, Serial Number, Asset Code, Manufacturer, Location, Assigned To, Condition, Status, Notes.

### Hard Disk
Same status filters as Tape Drive. Click **+ Add Hard Disk**: Label\*, Disk Type (HDD/SSD/NVMe/SAS/Other), Capacity, Interface (SATA/SAS/NVMe/IDE/USB/Other), Barcode, Serial Number, Asset Code, Manufacturer, Location, Assigned To, Condition, Status, Notes.

### Misc Items
Filter by Active / Archived and by Priority (High/Normal/Low). Click **+ Add Item**: Title\*, Category (free text with suggestions), Priority, Status, Description.

> **Note:** Company card management (Card Dashboard / Card Purchase) is not part of Archive — it's found under Purchase Requests ([Section 6](#6-purchase-requests)).

---

## 15. Projects
Plans and tracks IT projects from the idea stage through to completion, on a Kanban board.

### Dashboard
Counts of projects by status, upcoming due dates and recent project activity.

### Kanban Board
Three columns — **On Paper** (planned), **On Going** (in progress) and **Completed**. Each card shows the project reference (generated automatically, e.g. PRJ-20261205-001), name, client, priority, due date and owner. Use **+ Add Follow Up** on a card to log a progress note against that project.

**Add a project**
1. Click **+ Add Project**.
2. Fill in: Name\*, Description, Client, Department, Branch, Assigned To, Priority, Status, Start Date, Due Date, Budget, Notes.
3. Save. The project appears in the column that matches its Status — change the status later to move it between columns.

### On Paper / On Going / Completed
The same projects as list views, one page per status, with search and the usual Edit / Delete buttons. The Export Center produces Excel (CSV) or PDF.

---

## 16. Administration (Admin only)
Visible only to Administrator accounts. Controls user access, system-wide settings, and document branding.

### User Management
**Add or edit a user**
1. Click **+ Add User** (or the edit icon on an existing user).
2. **Profile tab:** Name\*, Role\*, Password (leave blank on edit to keep the current one), Email, Phone, Branch, Department, avatar Color, Account Status, and the Module Access checklist — tick every module this user should see.
3. **Permissions tab:** for each module the user has access to, set View / Create / Edit / Delete / Export / Approve individually.
4. Save.

> **Note:** Deleting a user requires a separate, explicit confirmation — this action cannot be undone.

### Bulk Data Upload
1. Choose the target module/entity from the dropdown (Inventory Items, Assets, Software Keys, SIM Cards, Work Orders, and many more).
2. Click **Download CSV Template** to get the correct column layout.
3. Fill in the template, then **Select CSV File** to upload it — the parsed rows are shown in a preview.
4. Click **Upload & Process** to import.

### Activity Log
A searchable, filterable audit trail of actions across the system (filter by module or user), with summary KPI cards and CSV export.

### Dashboard UI Manager
Controls which module cards appear on a given user's Master Dashboard and whether each tab is accessible. Select a user under *Configure for:*, adjust, then **Save Changes** — or use **Copy From…** to clone another user's configuration, or **Reset to Defaults**.

### Crystal Report Designer
Configures the branding used on generated PDF reports: upload a company logo (adjustable height), optionally enable a centre watermark (reuse the logo or upload a separate watermark image, with adjustable size/opacity). Use **Preview PDF** to check the result before **Save Settings**.

### Templates
A tabbed designer covering the branding of seven printed document types:

| Tab | Controls the printed look of |
|---|---|
| Work Permit Template | Work Permit documents (Section 8) |
| Work Completion Certificate | Completion certificates for work orders |
| Asset Handover | Asset Handover letters (Section 3) |
| SIM Assign | SIM assignment letters (Section 7) |
| Monitor Devices | Monitor Devices export list (Section 9) |
| Card Purchase | Card purchase documents (Section 6) |
| Works Library | Completed Work print-outs (Section 11) |

Each tab offers the same set of controls — company logo, watermark, header text/colour, footer text — with a live preview, a **Preview PDF** button for a sample print, and **Save Settings** / **Reset**.

### Logo Manager
Sets the single application-wide logo shown in the top-right corner of every page (distinct from the per-document Templates above). Choose File, review the live preview, then **Save Logo** (max 2MB) or **Remove Current**.


### Backup & Restore
One page for protecting the whole system's data — every module, users, permissions and settings.

**Download Full Backup** saves a complete snapshot to your computer in one click. **Restore from Backup** replaces *all* current data with the contents of a backup file — it cannot be undone, so verify the file first (see below).

**Periodic Backup** makes backups automatically on the server:
1. Tick **Enable periodic backup**.
2. Choose **Run every** (1 hour up to 7 days) and **Keep last** (how many backups to retain — older ones are deleted automatically).
3. Click **Save Schedule**. The page shows when the next backup will run. **Run Backup Now** makes one immediately.

**Backup Data Verification** proves a backup is usable *before* you need it. Every automatic backup is checked as soon as it is created, and you can check any backup at any time with **Verify**. The check covers: file size and SHA-256 checksum, a readable archive, the essential tables present, a full read of every data block, and a table count compared with the live database. A recent backup & verification log is shown below the list. Use **Verify a backup file…** to test a file you downloaded earlier, for example just before restoring it. Each saved backup can also be downloaded or deleted from the list.

> **Tip:** automatic backups are stored on the same server as the application. Download a copy regularly and keep it somewhere else.

### Header Banner
Shows a scrolling announcement across the top of every page for all users — useful for maintenance notices.
1. Tick **Show banner** and type the message (up to 500 characters).
2. Choose a **Colour** and **Speed**; the preview shows how it will look.
3. Click **Save Banner**. To remove it, untick **Show banner** and save again.

The banner pauses while the mouse is over it.

---

---

## 17. Platform Features (everyone)

### Photos & Files
Attach photos and documents to **Assets, Inventory items, Service Records, Quotations and Stock Requests**. Open the record's Add / Edit window and scroll to the **Photos & Files** box:
1. Pick what the file is from the drop-down (for example *photo*, *before*, *after*, *invoice*, *delivery note*).
2. Click **Take photo** (on a phone this opens the camera), **Add files**, or drag files onto the box.
3. On a record you are still creating, files wait in the box and are uploaded when you click Save.

Photos are shrunk automatically. JPEG, PNG, WebP and PDF files are accepted, up to 6 MB each and 30 per record. Click a thumbnail to enlarge it (PDFs open in a new tab) and use the ✕ on a thumbnail to delete it. The Assets and Inventory lists show a small thumbnail and a paper-clip count beside each record, and the record's view window shows its gallery.

### QR Labels
Print a scannable label for an asset or inventory item. In the Add / Edit window click **QR label** for one record, or use **QR Labels** above the Assets or Inventory list to print labels for the rows currently shown (filter the list first; up to 200 at a time). Labels are 62 × 30 mm, three across. Scanning one with a phone camera opens that record in O.S.I.R.I.S (after login if needed).

### Light / Dark Mode
The sun / moon button at the top right switches between dark and light themes. Your choice is remembered on this browser, and the button is also on the login screen.

### Collapsing the Menu
The button to the left of the page title shrinks the side menu to icons only, to give tables more room. Hover over an icon to see its name. Your choice is remembered on this browser.

### Documentation
The book button next to the theme switch opens this documentation in a new tab.

### About O.S.I.R.I.S
Click the **O.S.I.R.I.S** title or the animated eye logo (login screen or any side menu) to see who created the application and a summary of every module.

---

## Appendix: Cross-Cutting Workflows

### Status Fields Drive List Placement
Many modules use a status dropdown as the mechanism that moves a record between different list pages, rather than a separate "move" action. Changing the status field is enough:

| Module | Status field | Effect |
|---|---|---|
| Quotations | PO Status | Pending → Approved → Issued → Delivered / Cancelled |
| Quotations | Supplier Status | Waiting / Not Send / Send / Rejected / Hold |
| Purchase Requests | Status | Mail Req → Reminder → No Response / Response → Closed / Completed |
| Telecom (SIM) | Status | Determines which of 5 SIM list pages a record appears on |
| Work Management | Current Status | Running / Suspend / Closed — routes between the three list pages |
| Task Management | Status | Pending / In Progress / Done / Rejected — with a dedicated confirm-with-remarks step |

### Multi-Signatory Documents
Asset Handover captures four named sign-off roles in a single form (Asset-in-Charge, Received By, Verify by Assistant Manager, Approved by IT Manager) and generates one PDF for physical or digital signature — there's no separate approval-routing screen to visit.

### Auto-Calculated Fields
Several figures are computed automatically rather than entered by hand: Renewals urgency buckets (based on Due Date), Service Record SLA breach (SLA Hours vs. actual downtime), Card Purchase currency toggling (QAR/USD), and the "overdue" banners on Purchase Requests (>2 days) and Quotations (>3 days).

### Fine-Grained Permissions
The View / Create / Edit / Delete / Export / Approve permission matrix (Administration → User Management → Permissions tab) is what ultimately governs which of the actions in this guide are available to you. If something described here doesn't appear on your screen, check with your Administrator before assuming it's missing from the system.

### Centralized Document Branding
You never need to add a logo or letterhead to an individual printed document yourself. Every printable output — permits, certificates, handover letters, SIM assignment letters, monitoring lists, card purchase documents, and Works Library exports — pulls its logo, watermark, and colour scheme from the templates configured once, centrally, under Administration → Templates.
