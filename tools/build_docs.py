#!/usr/bin/env python3
"""Builds public/docs.html from USER_GUIDE.md and the screenshots in public/docs/img/.
Usage:  pip install markdown pillow  &&  python3 tools/build_docs.py
Edit USER_GUIDE.md for wording; edit SHOTS below to change which screenshot appears under which heading."""
import re, html, os, sys
import markdown
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUIDE = os.path.join(ROOT, 'USER_GUIDE.md')
IMG = os.path.join(ROOT, 'public', 'docs', 'img')
OUT = os.path.join(ROOT, 'public', 'docs.html')

# section number -> (icon, accent rgb, hero screenshot)
MODS = {
 1: ('🏠', '148,163,184', None), 2: ('📦', '59,130,246', 'stock-dashboard'), 3: ('🖥️', '20,184,166', 'asset-dashboard'),
 4: ('🔑', '168,85,247', 'key-dashboard'), 5: ('🧾', '245,158,11', 'quote-dashboard'), 6: ('🛒', '249,115,22', 'purchase-dashboard'),
 7: ('📡', '6,182,212', 'telecom-simdash'), 8: ('🛠️', '251,146,60', 'work-dashboard'), 9: ('💻', '99,102,241', 'device-dashboard'),
 10: ('🗓️', '34,197,94', 'renew-dashboard'), 11: ('📚', '236,72,153', 'lib-dashboard'), 12: ('🎧', '14,165,233', 'support-dashboard'),
 13: ('✅', '132,204,22', 'task-dashboard'), 14: ('🗄️', '148,163,184', 'archive-dashboard'), 15: ('🚀', '244,63,94', 'project-dashboard'),
 16: ('🛡️', '96,125,175', None), 17: ('✨', '94,234,212', None), 18: ('🔁', '148,163,184', None),
}
# (section, H3 title) -> [(image, caption)]
SHOTS = {
 (1, 'The Master Dashboard'): [('master-dashboard', 'Master Dashboard — one card per module you can access')],
 (1, 'Logging In'): [('feature-login', 'Login screen')],
 (2, 'Dashboard'): [('stock-dashboard', 'Osiris dashboard')],
 (2, 'Inventory'): [('stock-inventory', 'Inventory list'), ('stock-add-item', 'Add Item window')],
 (2, 'Movements'): [('stock-movements', 'Stock movements')], (2, 'Requests'): [('stock-requests', 'Stock requests')],
 (2, 'Suppliers'): [('stock-suppliers', 'Supplier directory')], (2, 'Reports'): [('stock-reports', 'Stock reports')],
 (3, 'Dashboard'): [('asset-dashboard', 'AssetCare dashboard')],
 (3, 'Assets'): [('asset-assets', 'Asset register'), ('asset-add-asset', 'Add Asset window')],
 (3, 'Service Records'): [('asset-service', 'Service records'), ('asset-add-service', 'New service record')],
 (3, 'Asset Handover'): [('asset-handover', 'Asset handover list')],
 (3, 'Asset Report / Service Reports'): [('asset-report', 'Asset report'), ('asset-service-reports', 'Service reports')],
 (4, 'Software & Apps'): [('key-apps', 'Software & apps')], (4, 'Software Keys'): [('key-keys', 'Software keys')],
 (4, 'Url & Cred'): [('key-urlcred', 'URLs & credentials')], (4, 'App License'): [('key-applicense', 'App licences')],
 (5, 'Dashboard'): [('quote-dashboard', 'Quotations dashboard')],
 (5, 'All Quotations'): [('quote-all', 'All quotations'), ('quote-add', 'Add Quotation window')],
 (5, 'Users (Approvers)'): [('quote-users', 'Approvers')],
 (6, 'Dashboard'): [('purchase-dashboard', 'Purchase dashboard')], (6, 'All Requests'): [('purchase-list', 'Purchase requests')],
 (6, 'Follow & Check'): [('purchase-follow', 'Follow & Check')], (6, 'Card Dashboard'): [('purchase-carddash', 'Card dashboard')],
 (6, 'Card Purchase'): [('purchase-card', 'Card purchase')],
 (7, 'SIM Management'): [('telecom-simdash', 'SIM dashboard'), ('telecom-simall', 'All SIM cards'), ('telecom-simassign', 'SIM assign')],
 (7, 'Broadband Management'): [('telecom-bbdash', 'Broadband dashboard'), ('telecom-bblist', 'Broadband connections')],
 (8, 'Work Orders'): [('work-dashboard', 'Work dashboard'), ('work-running', 'Running work orders')],
 (8, 'Work Permits'): [('work-permits', 'Work permits')], (8, 'Work Follow Up'): [('work-followup', 'Work follow-up')],
 (8, 'Reports'): [('work-reports', 'Work reports')],
 (9, 'All Devices'): [('device-dashboard', 'Devices dashboard'), ('device-list', 'All devices')],
 (9, 'Monitor Devices'): [('device-monitor', 'Monitor devices')], (9, 'Remote & Access'): [('device-remote', 'Remote access')],
 (9, 'Reports'): [('device-reports', 'Device reports')],
 (10, 'Dashboard'): [('renew-dashboard', 'Renewals dashboard')], (10, 'Pending'): [('renew-pending', 'Pending renewals')],
 (10, 'Not Renewing'): [('renew-notrenew', 'Not renewing')], (10, 'Ctraac Renewals (Vehicle GPS)'): [('renew-special', 'Special renewals')],
 (11, 'SIM Library'): [('lib-sim', 'SIM library')], (11, 'Works Library'): [('lib-works', 'Works library')],
 (12, 'Support Tickets'): [('support-dashboard', 'Support dashboard'), ('support-tickets', 'Support tickets')],
 (12, 'Reminders'): [('support-reminder', 'Reminders')], (12, 'Reports'): [('support-reports', 'Support reports')],
 (13, 'Task Scheduler'): [('task-dashboard', 'Task dashboard'), ('task-scheduler', 'Task scheduler')],
 (13, 'Daily / Weekly / Monthly Tasks'): [('task-daily', 'Daily tasks')], (13, 'Pending Tasks'): [('task-pending', 'Pending tasks')],
 (14, 'Dismantling Items'): [('archive-dashboard', 'Archive dashboard'), ('archive-dismantling', 'Dismantling items')],
 (14, 'Tape Drive'): [('archive-tape', 'Tape drives')], (14, 'Hard Disk'): [('archive-disk', 'Hard disks')], (14, 'Misc Items'): [('archive-misc', 'Misc items')],
 (15, 'Dashboard'): [('project-dashboard', 'Projects dashboard')], (15, 'Kanban Board'): [('project-kanban', 'Kanban board')],
 (15, 'On Paper / On Going / Completed'): [('project-ongoing', 'Projects in progress')],
 (16, 'User Management'): [('admin-users', 'User management')], (16, 'Bulk Data Upload'): [('admin-bulk', 'Bulk data upload')],
 (16, 'Activity Log'): [('admin-log', 'Activity log')], (16, 'Dashboard UI Manager'): [('admin-ui', 'Dashboard UI manager')],
 (16, 'Crystal Report Designer'): [('admin-crystal', 'Crystal report designer')], (16, 'Templates'): [('admin-templates', 'Document templates')],
 (16, 'Logo Manager'): [('admin-logo', 'Logo manager')],
 (16, 'Backup & Restore'): [('admin-backup', 'Backup & Restore: periodic backup, header banner and verification')],
 (16, 'Header Banner'): [('feature-banner', 'A banner scrolling across the top of the page')],
 (17, 'Photos & Files'): [('feature-photos', 'Photos & Files box in an Edit window'), ('feature-thumbs', 'Thumbnails and counts in the list')],
 (17, 'QR Labels'): [('feature-qr', 'A printable QR label')], (17, 'Light / Dark Mode'): [('feature-light', 'Light mode')],
 (17, 'Collapsing the Menu'): [('feature-collapsed', 'Menu collapsed to icons')], (17, 'About O.S.I.R.I.S'): [('feature-about', 'About window')],
}

def slug(t):
    return re.sub(r'[^a-z0-9]+', '-', t.lower()).strip('-')

def fig(name, cap):
    p = os.path.join(IMG, name + '.webp')
    if not os.path.exists(p):
        print('  missing image', name); return ''
    w, h = Image.open(p).size
    return (f'<figure class="shot"><img src="docs/img/{name}.webp" alt="{html.escape(cap)}" width="{w}" height="{h}" loading="lazy">'
            f'<figcaption>{html.escape(cap)}</figcaption></figure>')

def md(text):
    return markdown.markdown(text, extensions=['tables', 'sane_lists'])

src = open(GUIDE, encoding='utf-8').read()
body = src.split('\n---\n', 1)[1]            # drop title + TOC
parts = re.split(r'\n(?=## )', '\n' + body.strip())
sections = []
for part in parts:
    part = part.strip().strip('-').strip()
    m = re.match(r'## (?:(\d+)\. )?(.+)', part)
    if not m: continue
    num = int(m.group(1)) if m.group(1) else 18
    title = m.group(2).strip()
    rest = part[m.end():]
    chunks = re.split(r'\n(?=### )', rest)
    intro = chunks[0]
    subs = []
    for c in chunks[1:]:
        hm = re.match(r'### (.+)', c)
        subs.append((hm.group(1).strip(), c[hm.end():]))
    sections.append((num, title, intro, subs))

toc, content = [], []
for num, title, intro, subs in sections:
    icon, rgb, hero = MODS.get(num, ('', '148,163,184', None))
    sid = f's{num}' if num != 18 else 'appendix'
    label = title if num == 18 else f'{num}. {title}'
    toc.append((sid, label, icon, [(slug(f'{sid}-{t}'), t) for t, _ in subs], rgb))
    out = [f'<section class="mod" id="{sid}" style="--mc:{rgb}"><header class="mh"><span class="mi">{icon}</span><div><h2>{html.escape(label)}</h2></div></header>']
    out.append('<div class="body">' + md(intro))
    if hero: out.append(fig(hero, f'{title.split(" — ")[0]} — overview'))
    out.append('</div>')
    for t, text in subs:
        shots = SHOTS.get((num, t), [])
        h = md(text)
        figs = ''.join(fig(n, c) for n, c in shots)
        if figs:
            figs = f'<div class="shots">{figs}</div>'
            i = h.find('</p>')
            h = (h[:i + 4] + figs + h[i + 4:]) if i != -1 else figs + h
        out.append(f'<article class="sub" id="{slug(sid + "-" + t)}"><h3>{html.escape(t)}</h3>{h}</article>')
    out.append('</section>')
    content.append('\n'.join(out))

toc_html = ''.join(
    f'<li class="tm" style="--mc:{rgb}"><a href="#{sid}" class="tl"><span>{icon}</span>{html.escape(label)}</a>'
    + ('<ul>' + ''.join(f'<li><a href="#{ssid}">{html.escape(t)}</a></li>' for ssid, t in subs) + '</ul>' if subs else '') + '</li>'
    for sid, label, icon, subs, rgb in toc)

MARK = '''<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true"><g stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round"><path d="M32 2.5v4M21.5 5.5l2 3.4M42.5 5.5l-2 3.4"/></g><path d="M32 12 58 56H6Z" fill="rgba(59,130,246,.13)" stroke="#60a5fa" stroke-width="3" stroke-linejoin="round"/><path d="M19 43Q32 31 45 43Q32 55 19 43Z" fill="#0b0e14" stroke="#5eead4" stroke-width="2" stroke-linejoin="round"/><circle cx="32" cy="43" r="5.6" fill="#38bdf8"/><circle cx="32" cy="43" r="2.7" fill="#0b0e14"/><circle cx="33.6" cy="41.2" r="1.2" fill="#fff"/></svg>'''

PAGE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'docs_template.html'), encoding='utf-8').read()
PAGE = PAGE.replace('{{MARK}}', MARK).replace('{{TOC}}', toc_html).replace('{{CONTENT}}', '\n'.join(content))
open(OUT, 'w', encoding='utf-8').write(PAGE)
print('wrote', OUT, f'{len(PAGE)//1024} KB,', len(sections), 'sections')
