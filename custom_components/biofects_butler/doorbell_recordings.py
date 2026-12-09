"""Authenticated playback for doorbell visits saved in the LLM Vision timeline."""

from asyncio import Lock, create_subprocess_exec, wait_for
from asyncio.subprocess import DEVNULL, PIPE
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from aiohttp import ClientError, ClientTimeout, web
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.http import HomeAssistantView
from homeassistant.util import dt as dt_util

CLIP_LENGTH = 20


def async_register_doorbell_recordings(hass, cameras, recording_api):
    """Register endpoints when the installation has configured doorbell cameras."""
    hass.http.register_view(DoorbellVisitsView(cameras))
    if recording_api:
        hass.http.register_view(DoorbellRecordingView(cameras, recording_api))


async def _visits(request, cameras):
    hass = request.app["hass"]
    user = request["hass_user"]
    visible = [camera for camera in cameras if user.permissions.check_entity(camera, POLICY_READ)]
    settings = next((entry for entry in hass.config_entries.async_entries("llmvision")
                     if entry.data.get("provider") == "Settings"), None)
    if settings is None or not visible:
        return []
    from ..llmvision.timeline import Timeline

    events = await Timeline(hass, settings).get_events_json(
        limit=100,
        cameras=visible,
        start=(dt_util.utcnow() - timedelta(days=30)).isoformat(),
        include_no_activity=True,
    )
    return [e for e in events if e["camera_name"] in visible and e["start"]]


class DoorbellVisitsView(HomeAssistantView):
    """List doorbell visits and their captions."""

    url = "/api/biofects_butler/doorbell_visits"
    name = "api:biofects_butler:doorbell_visits"

    def __init__(self, cameras):
        self.cameras = cameras

    async def get(self, request):
        events = await _visits(request, self.cameras)
        return self.json({"visits": [
            {
                "id": event["uid"],
                "camera": self.cameras[event["camera_name"]],
                "start": event["start"],
                "caption": event["description"],
            }
            for event in events[:20]
        ]})


class DoorbellRecordingView(HomeAssistantView):
    """Stream the Frigate clip associated with a visible timeline event."""

    url = "/api/biofects_butler/doorbell_visits/{visit_id}/video"
    name = "api:biofects_butler:doorbell_recording"

    def __init__(self, cameras, recording_api):
        self.cameras = cameras
        self.recording_api = recording_api
        self._clip_lock = Lock()

    async def get(self, request, visit_id):
        events = await _visits(request, self.cameras)
        event = next((e for e in events if e["uid"] == visit_id), None)
        if event is None:
            raise web.HTTPNotFound()
        timestamp = dt_util.parse_datetime(event["start"])
        if timestamp is None:
            raise web.HTTPNotFound()
        start = int(dt_util.as_utc(timestamp).timestamp()) - 5
        end = min(start + CLIP_LENGTH, int(dt_util.utcnow().timestamp()))
        if end <= start:
            raise web.HTTPNotFound()
        camera = self.cameras[event["camera_name"]]
        url = f"{self.recording_api}/{camera}/start/{start}/end/{end}/clip.mp4"
        session = async_get_clientsession(request.app["hass"])
        try:
            async with self._clip_lock, session.get(
                url, timeout=ClientTimeout(total=30), allow_redirects=False
            ) as upstream:
                if upstream.status == 400:
                    raise web.HTTPNotFound()
                if upstream.status != 200 or upstream.content_type != "video/mp4":
                    raise web.HTTPBadGateway()
                source = await upstream.read()
        except (ClientError, TimeoutError) as err:
            raise web.HTTPBadGateway() from err

        # Write a conventional MP4 for clients that do not handle fragmented MP4.
        # FFmpeg decodes and encodes in software, independently of the NVR's GPU.
        hass = request.app["hass"]
        directory = await hass.async_add_executor_job(TemporaryDirectory)
        output = Path(directory.name) / "clip.mp4"
        try:
            async with self._clip_lock:
                process = await create_subprocess_exec(
                    "ffmpeg", "-v", "error", "-threads", "2", "-i", "pipe:0",
                    "-map", "0:v:0", "-vf", "scale=-2:720", "-pix_fmt", "yuv420p",
                    "-c:v", "libx264", "-preset", "ultrafast", "-threads", "2",
                    "-movflags", "+faststart", str(output),
                    stdin=PIPE, stdout=DEVNULL, stderr=DEVNULL,
                )
                try:
                    await wait_for(process.communicate(source), 30)
                except TimeoutError as err:
                    raise web.HTTPGatewayTimeout() from err
                finally:
                    if process.returncode is None:
                        process.kill()
                        await process.wait()
            if process.returncode != 0:
                raise web.HTTPBadGateway()
            clip = await hass.async_add_executor_job(output.read_bytes)
            if not clip:
                raise web.HTTPBadGateway()
        finally:
            await hass.async_add_executor_job(directory.cleanup)
        return web.Response(
            body=clip,
            content_type="video/mp4",
            headers={"Cache-Control": "private, no-store"},
        )
