import asyncio
import json
import sys
import datetime
from winsdk.windows.media.control import (
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
)

async def get_media_info(manager):
    try:
        current = manager.get_current_session()
        if not current:
            return None

        props = await current.try_get_media_properties_async()
        timeline = current.get_timeline_properties()
        playback = current.get_playback_info()

        now = datetime.datetime.now(datetime.timezone.utc)
        last_updated = timeline.last_updated_time

        base_position_ms = timeline.position.total_seconds() * 1000

        if playback.playback_status == GlobalSystemMediaTransportControlsSessionPlaybackStatus.PLAYING:
            elapsed_since_update = (now - last_updated).total_seconds() * 1000
            progress_ms = base_position_ms + elapsed_since_update
        else:
            progress_ms = base_position_ms

        duration_ms = timeline.end_time.total_seconds() * 1000

        return {
            "title": props.title,
            "artist": props.artist,
            "album": props.album_title,
            "isPlaying": playback.playback_status == GlobalSystemMediaTransportControlsSessionPlaybackStatus.PLAYING,
            "progressMs": progress_ms,
            "durationMs": duration_ms,
            "trackId": f"{props.title}-{props.artist}",
        }
    except Exception as e:
        return {"error": str(e)}

async def main():
    manager = await GlobalSystemMediaTransportControlsSessionManager.request_async()

    while True:
        info = await get_media_info(manager)
        if info:
            print(json.dumps(info))
        else:
            print(json.dumps({"isPlaying": False}))
        sys.stdout.flush()
        await asyncio.sleep(0.5)  # Update twice per second for better sync

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.stdout.flush()
