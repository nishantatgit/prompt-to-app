"""Unexpected errors answered as JSON the browser can read.

Starlette answers an unhandled error from its outermost layer, outside the
CORS middleware, so the 500 goes out without Access-Control-Allow-Origin.
app.vyskar.com is on another origin, so the browser hides that answer and
reports a network failure: the app then said "Can't reach Vyskar right now.
Check your connection", which sent people to check a connection that was
fine.

This middleware sits inside CORS and turns such an error into a 500 with a
plain `detail`, so the browser can read it and the app shows it. The error
is still logged in full for `fly logs`, with a server_error event.
"""

import sys
import traceback

from fastapi.responses import JSONResponse

from api.events import log_event

SERVER_ERROR = "Something went wrong on Vyskar's side. Try again in a moment."


class ServerErrors:
    """ASGI middleware: answers an unhandled error with a JSON 500, unless
    the response had already started, when nothing more can be sent."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracked_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracked_send)
        except Exception as error:
            if started:
                raise
            # Only the method and path: no query string, headers or body,
            # which can hold keys or tokens.
            log_event(
                "server_error",
                "",
                method=scope.get("method", ""),
                path=scope.get("path", ""),
                error=type(error).__name__,
            )
            traceback.print_exc(file=sys.stderr)
            response = JSONResponse({"detail": SERVER_ERROR}, status_code=500)
            await response(scope, receive, send)
