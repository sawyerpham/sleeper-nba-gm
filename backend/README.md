# Backend

Python 3.13 + FastAPI. Setup and run: see the [main README](../README.md).

## Changing the privacy policy or terms

Edit `frontend/src/core/Legal.jsx`, then update `TERMS_DATE` in `frontend/src/core/site.js` and `TERMS_VERSION` in
`backend/app/accounts.py`. The version each person agreed to is saved.

## iPhone widget

It runs through the Claude iOS app's widget, not a native app of this project. Settings > Phone widget makes a private,
read-only link, `GET /api/widget/<secret>`, that needs no sign-in. Only the link's hash is stored, a new link stops the old
one, and the access log hides the secret. The code is in `backend/app/widget.py`.
