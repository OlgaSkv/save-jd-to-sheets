# JD to Sheets

A Chrome extension that extracts job descriptions from job posting websites and saves them to Google Sheets for tracking and analysis.

## Overview

This extension automatically captures job postings from popular boards such as LinkedIn, Indeed, Greenhouse, Lever, and Workday, then stores them in a Google Sheet with metadata like timestamp, URL, and a unique identifier.

## Features

- One-click job description capture
- Multi-source extraction (JSON-LD, semantic HTML, heuristics, Readability.js)
- URL canonicalization for deduplication
- Automatic chunking for long descriptions
- Metadata extraction (title, company)
- Works across iframes

## Prerequisites

- Google Chrome v88+
- Google Account
- Google Cloud project with **Sheets API** enabled
- Basic familiarity with Chrome Extensions

## Installation Guide

### 1. Create and Configure Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. At the top of the page, open the **project selector dropdown** → click **New Project** → name it (e.g., `Job Capture`) → click **Create**
3. Once created, **select the project**
4. In the left sidebar, navigate to: `APIs & Services → Library`
5. Search for and enable **Google Sheets API**

### 2. Create Google Sheet

1. Go to [Google Sheets](https://sheets.google.com) and create a new spreadsheet
2. Add column headers in row 1:
   - **A1**: `job_uid`
   - **B1**: `date_saved` 
   - **C1**: `job_url`
   - **D1**: `job_description`
   - **E1**: `parsed`
3. Copy the Sheet ID from the URL (the long string between `/d/` and `/edit`)

### 3. Set Up OAuth Consent Screen

1. In the left sidebar, go to: `APIs & Services → OAuth consent screen`
   
   > **Note:** The OAuth consent screen is located inside the "APIs & Services" section of the Google Cloud Console.

2. Choose **External** and click **Create**
3. Fill in the required fields:
   - **App name**: JD to Sheets
   - **User support email**: your Gmail address
   - **Developer contact email**: same Gmail
4. Click **Save and Continue**
5. On the **Scopes** page, click **Add or Remove Scopes**, then select: `https://www.googleapis.com/auth/spreadsheets`
6. Click **Update → Save and Continue**

#### Add Yourself as a Test User

1. On the same page, scroll down to the **Audience** section
2. Under **Test users**, click **Add users**
3. Enter the Gmail account you'll use in Chrome
4. Click **Save and Continue**

> **Important:** Only users listed here can authorize your app while it's in *Testing* mode. If you skip this, you'll see "Access blocked" or "bad client id" errors.

### 4. Create OAuth Client ID

1. In the left sidebar, go to: `APIs & Services → Credentials`
2. Click **Create Credentials → OAuth client ID**
3. Choose **Application type → Chrome Extension**
4. Leave the "Application ID" field blank (you'll fill this after loading the extension in Chrome)
5. Click **Create**
6. Copy the generated **Client ID** (format: `123456789012-abcdefghijklmnop.apps.googleusercontent.com`)

### 5. Configure the Extension

1. Clone or download this repository
2. Copy `config.template.js` to `config.js`:
   ```bash
   cp config.template.js config.js
   ```
3. Edit `config.js` with your Google Sheet ID and settings:
   ```javascript
   const SHEET_ID = "your-google-sheet-id-here"; // From step 2
   const RANGE = "Sheet1!A:E";
   const TIMEZONE = "America/New_York";
   ```
4. Copy `manifest.sample.json` to `manifest.json`:
   ```bash
   cp manifest.sample.json manifest.json
   ```
5. Add your **Client ID** to `manifest.json`:
   ```json
   {
     "oauth2": {
       "client_id": "123456789012-abcdefghijklmnop.apps.googleusercontent.com",
       "scopes": ["https://www.googleapis.com/auth/spreadsheets"]
     }
   }
   ```

### 6. Load the Extension in Chrome

1. Open Chrome and go to: `chrome://extensions/`
2. Turn on **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked** → select this project's folder
4. Copy the **Extension ID** (format: `abcdefghijklmnoabcdefghijklmno`)

### 7. Link Extension ID in Google Cloud

1. Return to **Google Cloud Console → APIs & Services → Credentials**
2. Open your existing **OAuth Client ID** (type = *Chrome Extension*)
3. In the **Application ID** field, paste your **Extension ID** from Chrome
4. Click **Save**

> **Note:** The Extension ID only changes if you move the extension to a different folder path on your computer. Reloading the extension does not change the ID.

### 8. Verify Setup

1. Reload your extension in Chrome
2. Navigate to any job posting page
3. Click the extension icon (a Google sign-in window should appear)
4. After authorization, check your Google Sheet to confirm data appears

## Usage

1. Navigate to any job posting page
2. Click the extension icon in the toolbar
3. Check extension status at `chrome://extensions/` → **JD to Sheets**:
   - **Success**: If there's no "Errors" button, the job was saved successfully
   - **Errors**: If an "Errors" button appears, click it to see error details
4. Verify the data appears in your Google Sheet

## Troubleshooting

### "Access blocked" Error

- Verify you're listed as a Test User under `APIs & Services → OAuth consent screen → Audience → Test users`
- Ensure you're signed in with that same Google account in Chrome
- Double-check the OAuth consent screen configuration

### "OAuth2 request failed: bad client id" Error

If you see this error:

```
Unchecked runtime.lastError: OAuth2 request failed:
Service responded with error: 'bad client id: ...'
```

Follow this checklist:

1. **Verify Client Type**: OAuth Client must be **Chrome Extension**, not Web or Desktop
2. **Link Extension ID**: 
   - Copy Extension ID from `chrome://extensions/`
   - Add it to OAuth Client's **Application ID** field in Google Cloud Console
3. **Match Client ID**: Ensure `client_id` in `manifest.json` matches Google Cloud exactly
4. **Same Project**: Confirm OAuth Client and Sheets API are in the same Google Cloud project
5. **Test User Status**: Verify you're listed in `APIs & Services → OAuth consent screen → Test users`
6. **Scope Alignment**: Both `manifest.json` and consent screen must include `https://www.googleapis.com/auth/spreadsheets`
7. **Clear Cache**: Remove extension, reload, and sign in again

### "Couldn't find a job description" Error

- Ensure the page has fully loaded before clicking the extension
- Verify the page contains actual job description content (not just a job title/summary)
- Check for errors at `chrome://extensions/` → **JD to Sheets** → click **Errors** button if present
- Try refreshing the page and clicking the extension again

### "No Google auth token" Error

- Verify `client_id` in `manifest.json` matches Google Cloud Console exactly
- Ensure Extension ID is correctly added to OAuth configuration in Google Cloud
- Remove and re-add the extension to clear cached auth tokens

### Extension Not Loading

- Check for errors in `chrome://extensions/`
- Verify `config.js` exists and contains valid configuration
- Ensure `manifest.json` exists and is valid JSON
- Confirm all required files are present in the extension directory

## Data Structure

The extension creates a Google Sheet with the following columns:

| Column | Description |
|--------|-------------|
| `job_uid` | Unique 5-character hash of canonical URL |
| `date_saved` | Date (YYYY-MM-DD, local timezone) |
| `job_url` | Job posting URL |
| `job_description` | Extracted text |
| `parsed` | Boolean flag (default: false) |

> **Note:** Long descriptions are automatically split across multiple rows using the same `job_uid`.

## File Structure

```
save-jd-to-sheets/
├── background.js          # Main extension logic
├── config.template.js     # Configuration template
├── config.js              # Your config (not tracked in git)
├── manifest.sample.json   # Manifest template
├── manifest.json          # Your manifest (not tracked in git)
├── Readability.js         # Mozilla Readability library
├── README.md              # This file
└── .gitignore            # Git ignore rules
```

## Configuration

### Timezone Settings

Adjust the timezone in `config.js`:
```javascript
const TIMEZONE = "America/New_York"; // Default timezone
```

Refer to the [TZ database](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) for valid timezone names.

### Sheet Range Settings

Modify the target range in `config.js`:
```javascript
const RANGE = "Sheet1!A:E"; // Change sheet name if needed
```

## Supported Job Boards

The extension is optimized for the following platforms:

- LinkedIn (`*.linkedin.com`)
- Indeed (`*.indeed.com`)
- Greenhouse (`*.greenhouse.io`)
- Lever (`*.lever.co`)
- Workday (`*.workday.com`)
- General job posting sites

## Security

- Configuration files (`config.js` and `manifest.json`) are excluded from version control
- Minimal permissions requested:
  - `identity`: Google OAuth authentication
  - `scripting`: Content injection for job description extraction
  - `activeTab`: Access to current tab only
  - `storage`: Cache authentication tokens
- Data is transmitted exclusively to your personal Google Sheet
- Extension activates only when manually triggered

## Compatibility

- Google Chrome 88+
- Chromium-based browsers (Edge, Brave, Opera)
- Manifest V3 compliant

## Development

For development and debugging:
- Go to `chrome://extensions/` → **JD to Sheets**
- If no "Errors" button appears, the extension is working correctly
- Click the "Errors" button (if present) to view detailed error messages
- Extension reloads automatically preserve Extension ID when files remain in the same directory

## License

This project is provided **as-is** for personal use.

**Version:** 1.0.0
