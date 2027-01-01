# Milestone 3 fixture pack: coursework formats

Run this example with [Pantheon Preview 3 for Windows](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3).

Synthetic coursework for testing the reader's Milestone 3 formats: PDF text, scanned PDF pages, Word headings and tables, Excel cells, CSV and TSV. Every college, module, room and request is fictional. The request log has no personal data.

The eight sample files are ready to import together. The desktop check used the Windows English OCR recognizer.

## Regenerate

From the repository root, with the existing Windows virtual environment (standard library only, no pip installs):

```powershell
& ./.venv/Scripts/python.exe examples/milestone-3/generate_fixtures.py --dry-run
& ./.venv/Scripts/python.exe examples/milestone-3/generate_fixtures.py
```

The first command checks the expected passages in memory and writes nothing. The second writes the eight files beside the script and prints a SHA-256 for each. Timestamps and object IDs are fixed, so the same Windows font, Python and zlib versions give identical bytes. Record the hashes from your run in the PR, not here, because zlib output can differ between versions.

## Files

| File | Format | What it exercises |
| --- | --- | --- |
| `brief-native.pdf` | PDF, 2 pages, text layer | Native text per page, dates, marking weights, booking rules |
| `brief-image-only.pdf` | PDF, 1 page, image only | Windows OCR reads the notice and labels the recovered text |
| `brief-mixed-native-image.pdf` | PDF, 3 pages | Native text on pages 1 and 3, scanned timetable on page 2 |
| `rubric-criteria.docx` | Word | Heading 1, a custom "Rubric Heading" style with outline level 1, a fact table, a header and a footnote |
| `booking-supplement.docx` | Word | Second document with Heading 1 and Heading 2, precise dates and times |
| `room-schedule.xlsx` | Excel | Sheets "Rooms" and "Bookings", shared strings, date, time and datetime cells |
| `room-calendar.csv` | CSV, CRLF line endings | A quoted field containing a comma |
| `booking-requests.tsv` | TSV, LF line endings | Tab-separated synthetic requests |

## Expected passages

Each line is a substring the reader output should contain. Exact text matters: "Friday closes at 17:00." is a sentence, not a heading.

**brief-native.pdf**
- `Submission deadline: 16:00 UK time (GMT) on Friday 12 March 2027.` (page 1)
- `Criterion B: Booking information, 30 percent.` (page 2)
- `Friday closes at 17:00.` (page 2)

**brief-image-only.pdf**
- The page has no text layer. Importing it should show Page 1 and an OCR label.
- Expected OCR text: `FRIDAY CLOSING TIME 17:00` and `SUBMIT BOOKING GUIDE BY 16:00 GMT`.

**brief-mixed-native-image.pdf**
- Page 1: `Friday 12 March 2027, 16:00 UK time (GMT). Upload to the course portal.`
- Page 2: scanned page with an OCR label. Expected text: `BOOKINGS FOR 12 MAR OPEN 08:00 ON 26 FEB`.
- Page 3: `4. Submit by 16:00 GMT on Friday 12 March 2027.`

**rubric-criteria.docx**
- `Assessment overview > Criterion A: Accessibility (40 percent)`
- `Assessment overview > Criterion B: Booking information (30 percent)`
- `Maximum per student per day | 2 hours`
- `Friday closing time | 17:00`
- Must be absent: the header text `Internal moderation copy`, and the footnote text `Room 3.02 is reached by stairs only, so do not describe it as step-free.` Headers and footnotes are outside the current reader's coverage, so their absence is the expected result.

**booking-supplement.docx**
- `Bookings for Friday 12 March 2027 open at 08:00 on Friday 26 February 2027.`
- `Booking calendar supplement > Room access`
- `Rooms 1.08 and 2.14 are step-free. Room 3.02 is reached by stairs only.`

**room-schedule.xlsx**
- `Sheet: Rooms`
- `A3 2.14 | B3 8 | C3 Yes | D3 No | E3 Yes | F3 Quiet room, no induction loop`
- `Sheet: Bookings`
- `A5 46458 | B5 0.625 | C5` (the date is stored as an Excel serial number; the reader shows the raw value, not 12/03/2027)

**room-calendar.csv**
- `12/03/2027,15:00,17:00,1.08,6,Yes,26/02/2027 08:00,"Level 1 entrance, step-free route"` (the quotes stay in the raw text)

**booking-requests.tsv**
- `REQ-003<TAB>3.02<TAB>2027-03-12<TAB>13:00<TAB>15:00<TAB>Step-free route<TAB>Declined`

## Facts that must agree across files

- Module LSD210 Library Services Design, Alder Park College (fictional).
- Deadline: 16:00 UK time (GMT), Friday 12 March 2027.
- Weights: Criterion A 40 percent, Criterion B 30 percent, Criterion C 30 percent. Pass mark 40 percent.
- Rationale: 600 words, 540 to 660 accepted.
- Late work loses 5 percent of the mark per working day, up to 5 working days.
- Bookings open at 08:00, 14 days before the session. 8 March 2027 opens 22 February 2027. 12 March 2027 opens 26 February 2027.
- Maximum 2 hours per student per day. Cancel at least 2 hours before the start.
- Rooms: 1.08 (6 seats, step-free, induction loop), 2.14 (8 seats, step-free, no induction loop), 3.02 (4 seats, stairs only).
- Friday closes at 17:00. Monday to Thursday slots run 09:00 to 19:00 in two-hour blocks.

The 14-day rule and both weekdays are asserted in the generator.

## Known limits

- The clean scans use the Windows Arial font. Photographs, handwriting and low contrast can give different results.
- The XLSX cells use raw Excel serial numbers, so the reader shows numbers rather than formatted dates.
- The generator does not check the reader itself. The expected passages are checked against the file contents, not against the desktop app's output.
