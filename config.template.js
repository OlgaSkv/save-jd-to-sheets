/**
 * Configuration File Template
 * 
 * Setup Instructions:
 * 1. Copy this file: config.template.js → config.js
 * 2. Replace the placeholder values below with your actual credentials
 * 3. config.js is in .gitignore and will NOT be committed to git
 * 
 * This file is loaded by background.js using importScripts()
 */

// Google Sheets Configuration
const SHEET_ID = "YOUR_GOOGLE_SHEET_ID_HERE";
const RANGE = "Sheet1!A:E"; // Columns: job_uid, date_saved, job_url, job_description, parsed
const TIMEZONE = "America/New_York"; // See: https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
