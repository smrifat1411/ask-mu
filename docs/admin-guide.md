# Ask MU admin guide

This guide is for the people who run Ask MU in a browser: the admin and office staff. It covers roles, approvals, the review queue, notices and the admin pages. You do not need to be a developer.

Servers, backups, updates and alerts are in the [runbook](../deploy/RUNBOOK.md). This guide does not cover them.

## Getting to your pages

1. Sign in: with Google once it is set up, or until then with the email and password an admin gave you.
2. Open **Account**: the last tab of the bottom bar on a phone, of the left rail on a computer.
3. The Account page shows your profile and status, then **Your tools**: only what your role allows, each with what waits in it. **More** holds Settings, Privacy and Sign out.

| Link | Who sees it | Address |
|---|---|---|
| "N people are waiting for approval" | Class Rep, teacher, admin, when someone is waiting | `/home/approvals` |
| Review | Teacher, office staff, admin | `/home/review` |
| Users, Sources, Questions, Audit log | Admin | `/home/admin/...` |
| Add a notice | Class Rep, teacher, office staff, admin | `/home/notices/new` |
| Settings | Everyone signed in | `/home/settings` |

Apart from Settings, these links need an approved account. Pending, rejected and suspended accounts have guest access only.

## Your password

While sign-in is email and password, change yours in **Settings** under **Password**: type the current one, then the new one twice (8 to 72 characters), and press **Change password**. A wrong current password changes nothing. Places where you are already signed in stay signed in.

Forgot it? Ask another admin to make you a new one on Users (below). Ask MU sends no email, so there is no "forgot password" link.

## Roles

| Role | How a person gets it | What it adds |
|---|---|---|
| Student | Chooses it on the sign-up form | Nothing beyond the public sections yet |
| Class Rep | An admin sets it on Users | Approves students of their own department and batch. Adds notices, which show as Unverified |
| Teacher | Chooses it on the sign-up form | Approves students of their own department. Adds Official notices for their department. Verifies Unverified notices of their department |
| Office staff | Chooses it on the sign-up form | Adds Official notices. Verifies any Unverified notice. Reviews the answers of their own office, once an admin sets the office |
| Driver or helper | Chooses it on the sign-up form | No extra pages yet |
| Admin | Another admin sets it on Users | Everything: all approvals, all answers, all notices and the admin pages |

The sign-up form is called "Tell us who you are". Students give their Department, Student ID and Batch. Teachers give their Department. Everyone must tick the privacy box before "Submit for approval". Class Rep and Admin cannot be chosen on the form.

## Account statuses

| Status | Meaning | How it is set |
|---|---|---|
| Pending | Sent the form and is waiting. Guest access only | The person sends the form |
| Approved | Full access for the role | A reviewer on Approvals, or an admin on Users |
| Rejected | Request refused. The person sees "Fix and resubmit" and can send the form again | A reviewer on Approvals |
| Suspended | Guest access only. The account keeps its Student ID, so the person cannot rejoin with the same ID on another Google account | An admin on Users |

Someone who signed in but never sent the form also shows as Pending, as a Student with no details.

## Approving people

| Person waiting | Who can approve or reject them |
|---|---|
| Student | An admin, a Class Rep of the same department and batch, or a teacher of the same department |
| Teacher, Office staff, Driver or helper | An admin only |

Nobody can approve their own request.

1. Open the "people are waiting for approval" link, or go to `/home/approvals`.
2. Each card shows the name, email, role, department, batch and Student ID.
3. Check that the person is who they say they are.
4. Press **Approve** or **Reject**.

- A red "Same Student ID as another request" means two waiting requests use the same ID. Only one approved account can hold an ID, so find out which one is real first.
- If an approved account already holds the ID, approving shows "This Student ID is already linked to an approved account."
- A person cannot change their details while the request is open. If the details are wrong, reject it. They can then fix and send it again.

## Users page

`/home/admin/users`, admin only. Search by name, email or Student ID in "Search people". The page shows 50 people at a time, with Previous and Next.

Each row shows the person's initials, name, role, department, batch, Student ID or office, and their status. The email is not shown, but search finds people by it. Press a row to open its sheet: **Role**, **Status**, **Office** (for Office staff only) and **Save**, and, while sign-in is email and password, **Password**.

**Change a role**

1. Search for the person and press their row.
2. Pick the new role in **Role**.
3. Press **Save**. "Saved." appears and the sheet closes.

**Suspend someone, or lift a suspension**: in **Status**, pick **Suspended** or **Approved**, then press **Save**. The first option, such as "Approved (keep)", leaves the status as it is. You can set only Approved or Suspended here. Pending and Rejected come from the approval flow. Setting Approved here also approves a waiting person.

**Give office staff their office**

1. Set **Role** to **Office staff**.
2. Pick the office in **Office**. The list holds the offices named on the answer rows.
3. Press **Save**.

Office staff with "No office yet" can verify notices but cannot review answers. Moving someone away from Office staff clears their office.

Changes apply on the person's next page load, so a suspension takes effect at once.

**Add a user** (while sign-in is email and password)

1. Press **Add a user** above the search box.
2. Type their email and press **Add a user**.
3. The sheet shows the account and its first password, **once**: copy it and hand it over in person or in a private message. Nobody can see it again, you included.
4. They sign in with it, fill in "Tell us who you are" and change the password in Settings. Approve them on Approvals, or here.

An email that already has an account is refused; give that account a new password instead.

**Give someone a new password**: open their row, press **Make a new password** under **Password**, and hand over the password it shows once. Their old password stops working at once. This is how a forgotten password is replaced, an admin's too. Your own row does not open: change yours in Settings.

Both are written to the audit log, with who did it and whose account, never the password.

Your own row says "This is you. Another admin can change your role." Keep at least two admins, so that one can give the other a new password. If no admin is left, nobody can open the admin pages. Ask the developer to restore one with the `set-role.sql` script.

## Review page

`/home/review` has two parts: **Unverified notices** and **Answers**.

| You are | Unverified notices | Answers |
|---|---|---|
| Admin | All | All rows |
| Office staff with an office | All | Rows of your office only |
| Office staff with no office | All | None |
| Teacher | Notices for your department | None |

Answer rows with no office can be reviewed by an admin only.

### Answers

Answers are the rows behind the Admission, Services and Directory pages and behind chat. Filter them by state and by section (**All**, **Admission**, **Services**, **Directory**). The page shows 20 at a time.

| State | Meaning | Public? |
|---|---|---|
| Draft | Never approved, or changed since it was approved | No |
| Source changed | Approved, but the daily page check found that its source page changed since | Yes, with the note "The source page changed after this was reviewed, so this may be out of date." |
| Approved | Checked and approved by a reviewer | Yes |
| Rejected | Rejected by a reviewer | No |

Each card shows the English and Bangla text side by side, the contact, and a **Source page** link. "Edited here" means someone edited the row in the app.

**Approve**

1. Read the English and the Bangla text.
2. Open the Source page link and compare.
3. If both languages are right, press **Approve**.

A side marked "Missing. Edit to add it before approving." must be filled in first. Approving it as it is shows "Some details are not valid."

**Edit**

1. Press **Edit**.
2. Change the fields: Title in English, Title in Bangla, Answer in English, Answer in Bangla, Contact (optional).
3. Press **Save as draft**, or **Cancel**.
4. The row is now a Draft. Check it and press **Approve**.

- Editing an approved row takes it off chat and the public pages until you approve it again.
- You cannot change the section, topic, office or source page here.
- Once a row is edited here, later content loads leave it alone.
- "Chat can find it after the next content run" means the text is saved, but chat cannot find it until the next content run.

**Reject**

Press **Reject**. The row moves to Rejected and is not public. An approved row leaves chat and the public pages at once. It comes back as a Draft only if its text changes later. To undo a rejection, open the Rejected filter and press **Approve** or **Edit**.

**Source changed**: open the source page and compare it with the row. If the row is still right, press **Approve** and the note goes away. If not, edit it, then approve it.

### Unverified notices

Each notice shows its title, category, who it is for, date and text, with "Open the original" and "Open the file" when there are links.

- **Mark Official**: the notice shows as Official from then on.
- **Reject**: deletes the notice and its uploaded file at once. There is no confirm step, and the app cannot bring it back. The audit log keeps a copy.

Notices cannot be edited. To fix a wrong Unverified notice, reject it and add it again.

## Why chat says "not sure"

Chat answers questions about admission, fees, services, teachers and offices only from approved answer rows. Drafts are never public, and chat never uses them. When this guide was written, no answer rows were approved yet.

Until rows are approved:

- Those questions get "I’m not sure about this one, and I don’t want to guess. Please ask the office:" followed by a contact.
- The Admission, Services and Directory pages show "Nothing here yet".
- Notices, greetings and questions about Ask MU itself still work.

Approving is the admin's own job, and office staff share it for their own office. Approval says a person checked the text, in both languages, against its source. Do it on the Review page as described above, starting with the Draft filter.

## Adding a notice by hand

1. On Account, open **Add a notice**.
2. Fill in Title, Notice text, Category, Where it came from, Who it is for, Batch (optional), Date on the notice, Link to the original (optional) and Original file (optional, a PDF or image up to 10 MB).
3. Press **Add notice**. The app opens the new notice.

- The date cannot be in the future.
- A teacher's "Who it is for" is fixed to their own department.
- A Class Rep cannot pick "Posted here directly". They pick the channel the notice came from.
- The app cannot edit a notice, and cannot remove an Official one. Check the form before you press Add notice.

## Official and Unverified notices

| Label | Comes from |
|---|---|
| Official | Added by a teacher, office staff or admin; collected from the university website; or from a Telegram channel connected as Official, which is only for channels the university runs |
| Unverified | Added by a Class Rep, or from any other connected Telegram channel |

An Unverified notice shows: "Nobody with authority has checked this notice yet. Confirm it with the source before you act on it." It stays Unverified until someone presses **Mark Official** on the Review page.

## Sources page

`/home/admin/sources`, admin only. It lists where notices and answers come from, and lets you run, slow down or pause the two collectors.

**Collected automatically**: one card each for MU Website Notices (every 15 minutes at first) and MU Page Check (once a day).

| Badge | Meaning |
|---|---|
| Up to date | The source ran successfully within its window |
| Behind | No successful run within its window: 1 hour, or two of its intervals if that is longer; 26 hours for MU Page Check |
| Asked | You pressed Fetch now; the collector starts within 15 seconds |
| Fetching | The collector is running. The page follows it by itself |
| Paused | Someone turned off Run automatically. It is never Behind |

- **Last success**, **Next run**, **Items** (notices; for MU Page Check, pages checked), and **Last failure** when one happened. While a source is failing, a yellow box shows the error.
- **Fetch now** runs the collector at once. One request per source a minute: after one, the button counts down ("Ask again in 42 s"). It is off while the source is paused.
- **Settings**: how often (5, 15, 30 or 60 minutes; never less than 5, so Ask MU stays polite to the university's site) and **Run automatically** (off pauses it: no runs, no Fetch now; what it collected stays). MU Page Check stays once a day: it reads every answer's page.
- Every Fetch now, change and test alert is in the Audit log, area **Sources**.

**Alerts**: says whether Telegram alerts are set up. The bot token and chat ID live only in the server's environment (RUNBOOK, "Alerts"), never on this page. Once they are set, **Send a test alert** sends one through the monitor within 15 seconds, and the card shows whether it was sent.

**Forwarded by people**: channels people forward notices from. No collector runs for them, so they have no buttons and are never behind.

While a source is Behind, the Notices page shows everyone a line such as "MU Website Notices may be late." Press Fetch now; if it fails again, the yellow box says why. Tell the person who runs the server.

## Questions page

`/home/admin/questions`, admin only. It shows the newest 50 items in each list. **To do** (the default) hides finished items. **All** shows everything. No one's identity is kept.

**Unanswered**: questions chat could not answer, with the time and a reason.

| Reason | Meaning |
|---|---|
| Not sure of the topic | The model was not confident |
| No answer matched | No approved answer was close enough |
| Topic has no answers yet | A topic Ask MU does not cover yet, such as routines or buses |
| Model service was down | Part of the system was down |

"model said …" shows the model's guess. Pick the right topic in the list next to the question, which starts at "No topic yet". It saves at once and the question leaves To do. Questions with a topic you set are the only user data that may later be used to train the model, so pick the topic the question is really about.

**Reported answers**: answers people marked with "Wrong answer" in chat. Each shows the question, the answer and the answer row's key. Set the status to **Open**, **Fixed** or **Dismissed**. It saves at once. To fix an answer, edit and approve it on the Review page, then set the report to Fixed.

## Audit log

`/home/admin/audit`, admin only, read only. It lists every change, newest first, 50 at a time. **Older entries** goes back further.

Each entry shows the action, the item it changed, the time, who did it, and each changed field as old (struck through) → new. "System or loader" means no person is recorded: an automatic job, some command-line scripts, or an account that has since been deleted.

| Action | What happened |
|---|---|
| `profile.review` | A person was approved or rejected on Approvals |
| `profile.admin_update` | An admin changed a role, status or office on Users |
| `auth.create_user`, `auth.set_password` | An admin added an account, or gave one a new password, on Users |
| `content.review`, `content.reject` | An answer was approved or rejected |
| `content.change` | An answer's text changed, by an edit here or a content load |
| `content.handover` | A reviewer deleted their account, and their approved answers moved to another admin or went back to Draft |
| `notice.add`, `notice.verify`, `notice.reject` | A notice was added by hand, marked Official, or rejected and deleted |
| `unanswered.assign`, `report.status` | A topic or report status was set on Questions |
| Ends in `_script` | The same kind of change, made from the command line |

## Privacy

The public page `/privacy` tells users what Ask MU keeps. As an admin you should know it too.

- **Kept per person:** name and email, from Google or the account an admin made; role; for students, Student ID, department and batch; for teachers, department; for office staff, their office; and when they agreed to the privacy notice.
- **Not kept:** profile picture, phone number or location. A password is never stored as typed: the sign-in service keeps a one-way hash that nobody, the admin included, can read back.
- **Who sees it:** each person sees their own details. A reviewer sees a request while it is open. Admins see every account on Users.
- **Chat:** answered questions are not stored. Unanswered questions and reported answers are kept without name, email or address, with emails and long numbers masked. They are deleted after one year. The audit log never stores chat text.

**Deleting an account.** A person deletes their own account at the foot of **Settings**: press **Delete my account**, type `DELETE`, and confirm. The app has no button for an admin to delete someone else's account. To remove someone's access, suspend them.

When an account is deleted:

- Its details are removed.
- Answers that person approved pass to the longest-standing other admin, so they stay public. If no other admin exists, they go back to Draft and leave chat.
- Audit entries stay, but no longer name the person.
