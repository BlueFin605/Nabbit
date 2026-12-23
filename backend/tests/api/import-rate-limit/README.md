# import-rate-limit

This folder needs a backend with the normal import limit (30 an hour). `02 over limit` expects 429, so it cannot pass against a backend that raises the limit, such as the browser-suite stack (it sets `NABBIT_E2E_IMPORT_LIMIT`). Run this folder against a backend started without that variable.
