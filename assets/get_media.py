import asyncio
import json
import sys
import time
from winsdk.windows.media.control import GlobalSystemMediaTransportControlsSessionManager

async def get_media_info():
    manager = await GlobalSystemMediaTransportControlsSessionManager.request_async()
    
    while True:
        try:
            session = manager.get_current_session()
            if not session:
                print(json.dumps({"isPlaying": False}))
                sys.stdout.flush()
                await asyncio.sleep(0.5)
                continue

            # 1. Metadata
            props = await session.try_get_media_properties_async()
            
            # 2. Playback Info
            playback = session.get_playback_info()
            is_playing = playback.playback_status == 4 # 4 is Playing
            
            # 3. Timeline Properties
            timeline = session.get_timeline_properties()
            
            # 4. Progress Calculation
            # winsdk uses 100-nanosecond units (ticks) for TimeSpans/DateTime
            # 1 tick = 0.0001 ms
            
            duration_ms = timeline.end_time.duration / 10000
            position_ms = timeline.position.duration / 10000
            
            if is_playing:
                # Calculate elapsed time since last update
                # last_updated_time is a DateTime (ticks)
                now_ticks = time.time_ns() // 100 # Convert ns to 100-ns ticks
                # time.time_ns() is since epoch. last_updated_time is also since epoch (usually).
                # Actually last_updated_time in WinRT is since 1601-01-01.
                # However, python's time.time() is since 1970.
                
                # Safer: use the difference in system time
                # But WinRT provides a last_updated_time that we can compare with current time.
                # Let's use a simpler approach: track our own last check if we want, 
                # but the GSMTC timeline.position is exactly at last_updated_time.
                
                # We can use asyncio.get_event_loop().time() or similar if we want.
                # Or just use the duration since we last fetched.
                
                # Correct way using last_updated_time:
                # last_updated = timeline.last_updated_time.universal_time / 10000 # ms since 1601
                # current_time_ms = (time.time() * 1000) + 11644473600000 # ms since 1601
                # elapsed = current_time_ms - last_updated
                # progress_ms = position_ms + elapsed
                
                # Simpler approximation as per prompt description:
                # "If playing, it adds elapsed time since timeline.last_updated_time."
                # We'll do exactly that.
                
                import datetime
                # last_updated_time is a datetime object in winsdk-python
                last_updated = timeline.last_updated_time.timestamp() # epoch seconds
                elapsed_ms = (time.time() - last_updated) * 1000
                progress_ms = position_ms + elapsed_ms
            else:
                progress_ms = position_ms

            title = props.title
            artist = props.artist
            album = props.album_title
            
            data = {
                "title": title,
                "artist": artist,
                "album": album,
                "isPlaying": is_playing,
                "progressMs": int(progress_ms),
                "durationMs": int(duration_ms),
                "trackId": f"{title}-{artist}"
            }
            
            print(json.dumps(data))
            sys.stdout.flush()

        except Exception as e:
            # Silence errors in the loop to keep it running
            pass
            
        await asyncio.sleep(0.5)

if __name__ == "__main__":
    asyncio.run(get_media_info())
