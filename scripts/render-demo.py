"""Build the HandsLab demo from actual UI PNGs and an ordered JSON timeline.

Dependencies: Pillow and an FFmpeg build with libx264. The optional package
imageio-ffmpeg can be installed into .local/demo-recording/python-deps.

    python scripts/render-demo.py --sample 20
    python scripts/render-demo.py
    python scripts/render-demo.py --probe

--sample limits the total movie duration, including opening and closing cards.
Generated cards are labelled presentation material, never substitute UI captures.
"""

from __future__ import annotations

import argparse
from functools import lru_cache
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / ".local" / "demo-recording"
FPS = 25
PAPER = "#F1EEE5"
FOREST = "#234231"
INK = "#26322A"
MUTED = "#62695F"
RULE = "#CECFC1"
OCHRE = "#926525"


def run(command: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(
        command,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        **kwargs,
    )


def find_ffmpeg(explicit: str | None) -> str:
    local_dependencies = WORK / "python-deps"
    if local_dependencies.is_dir():
        sys.path.insert(0, str(local_dependencies))
    candidates = [explicit, os.environ.get("FFMPEG_BINARY"), shutil.which("ffmpeg")]
    try:
        import imageio_ffmpeg

        candidates.append(imageio_ffmpeg.get_ffmpeg_exe())
    except (ImportError, AttributeError, RuntimeError):
        pass
    for candidate in candidates:
        if not candidate:
            continue
        result = run(
            [str(candidate), "-hide_banner", "-encoders"],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        if result.returncode == 0 and "libx264" in result.stdout:
            return str(candidate)
        if explicit == candidate:
            raise ValueError("The specified FFmpeg does not provide libx264.")
    raise ValueError(
        "FFmpeg with libx264 was not found. Pass --ffmpeg or install "
        "imageio-ffmpeg into .local/demo-recording/python-deps."
    )


@lru_cache(maxsize=96)
def font(size: int, *, serif: bool = False, bold: bool = False):
    windows = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    name = ("georgiab.ttf" if bold else "georgia.ttf") if serif else (
        "arialbd.ttf" if bold else "arial.ttf"
    )
    fallbacks = [
        windows / name,
        Path("/usr/share/fonts/truetype/dejavu") / (
            "DejaVuSerif.ttf" if serif else "DejaVuSans.ttf"
        ),
    ]
    for path in fallbacks:
        if path.is_file():
            return ImageFont.truetype(str(path), size)
    raise ValueError("Install Georgia/Arial or DejaVu fonts with Cyrillic support.")


def wrap(draw, text: str, typeface, max_width: int) -> list[str]:
    lines = []
    for paragraph in text.splitlines() or [""]:
        current = ""
        for word in paragraph.split():
            proposed = f"{current} {word}".strip()
            if current and draw.textlength(proposed, font=typeface) > max_width:
                lines.append(current)
                current = word
            else:
                current = proposed
        lines.append(current)
    return lines


def fitted_text(draw, text, box, size, *, fill=INK, serif=False, bold=False,
                align="left", max_lines=2):
    left, top, right, bottom = box
    for point_size in range(size, max(14, size // 2) - 1, -1):
        typeface = font(point_size, serif=serif, bold=bold)
        lines = wrap(draw, text, typeface, right - left)
        line_height = round(point_size * 1.3)
        if (len(lines) <= max_lines and len(lines) * line_height <= bottom - top
                and all(draw.textlength(line, font=typeface) <= right-left for line in lines)):
            break
    else:
        raise ValueError(f"Text is too long for its display area: {text[:100]}")
    y = top + (bottom - top - len(lines) * line_height) // 2
    for line in lines:
        x = left if align == "left" else left + (right-left-draw.textlength(line, font=typeface))/2
        draw.text((x, y), line, font=typeface, fill=fill, anchor="lt")
        y += line_height


def card(size: tuple[int, int], closing=False, probe=False) -> Image.Image:
    width, height = size
    scale = width / 1920
    image = Image.new("RGB", size, PAPER)
    draw = ImageDraw.Draw(image)
    margin = round(130 * scale)
    draw.line((margin, round(height*.22), width-margin, round(height*.22)), fill=RULE, width=2)
    fitted_text(draw, "HandsLab", (margin, height*.28, width-margin, height*.48),
                round(112*scale), serif=True, fill=FOREST, align="center", max_lines=1)
    text = "Пробуйте. Меняйте. Исследуйте." if closing else "Практический STEM без специального оборудования"
    if probe:
        text = "Проверка кодирования видео"
    fitted_text(draw, text, (margin, height*.51, width-margin, height*.68),
                round(48*scale), align="center", max_lines=2)
    footer = "Реальный интерфейс приложения" if closing else "Демонстрация возможностей"
    if probe:
        footer = "Технический титр. Не запись интерфейса."
    fitted_text(draw, footer, (margin, height*.77, width-margin, height*.86),
                round(30*scale), fill=MUTED, align="center", max_lines=1)
    return image


def compose(source: Path, chapter: str, caption: str, size) -> Image.Image:
    width, height = size
    scale = width / 1920
    top_height = round(88 * scale)
    bottom_height = round(136 * scale)
    gap = round(16 * scale)
    margin = round(52 * scale)
    image = Image.new("RGB", size, PAPER)
    draw = ImageDraw.Draw(image)
    fitted_text(draw, "HandsLab", (margin, 0, round(310*scale), top_height),
                round(40*scale), fill=FOREST, serif=True, max_lines=1)
    fitted_text(draw, chapter, (round(350*scale), 0, width-margin, top_height),
                round(31*scale), fill=INK, bold=True, max_lines=1)
    draw.line((margin, top_height-1, width-margin, top_height-1), fill=RULE)
    with Image.open(source) as original:
        screenshot = ImageOps.exif_transpose(original).convert("RGB")
    available = (width - gap*2, height-top_height-bottom_height-gap*2)
    ratio = min(available[0]/screenshot.width, available[1]/screenshot.height)
    fitted = (max(1, round(screenshot.width*ratio)), max(1, round(screenshot.height*ratio)))
    screenshot = screenshot.resize(fitted, Image.Resampling.LANCZOS)
    x = (width-fitted[0])//2
    y = top_height+gap+(available[1]-fitted[1])//2
    image.paste(screenshot, (x, y))
    draw.line((margin, height-bottom_height, width-margin, height-bottom_height), fill=RULE)
    fitted_text(draw, caption, (margin, height-bottom_height+gap, width-margin, height-gap),
                round(36*scale), fill=INK, max_lines=2)
    return image


def load_timeline(path: Path, frames: Path, max_still: float, budget: float | None):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(data, list) or not data:
        raise ValueError("Timeline must contain a nonempty JSON array.")
    selected = []
    elapsed = 0.0
    for index, entry in enumerate(data):
        if not isinstance(entry, dict):
            raise ValueError(f"Timeline entry {index} must be an object.")
        filename = entry.get("file")
        if (not isinstance(filename, str) or not filename
                or Path(filename).name != filename or "/" in filename or "\\" in filename
                or Path(filename).suffix.lower() != ".png"):
            raise ValueError(f"Timeline entry {index}: file must be a PNG filename without directories.")
        source = (frames / filename).resolve()
        if not source.is_relative_to(frames.resolve()) or not source.is_file():
            raise ValueError(f"Missing or invalid screenshot: {filename}")
        duration = entry.get("duration")
        if (not isinstance(duration, (float, int)) or isinstance(duration, bool)
                or not math.isfinite(duration) or duration <= 0):
            raise ValueError(f"Timeline entry {index}: duration must be a finite positive number.")
        chapter = entry.get("chapter", "Демонстрация")
        caption = entry.get("caption", "")
        if not isinstance(chapter, str) or not isinstance(caption, str):
            raise ValueError(f"Timeline entry {index}: chapter and caption must be strings.")
        effective = min(duration, max_still)
        if budget is not None:
            effective = min(effective, budget-elapsed)
        if effective <= 0:
            break
        selected.append({"source": source, "file": filename, "chapter": chapter,
                         "caption": caption, "original_duration": duration,
                         "duration": effective, "kind": entry.get("kind", "ui")})
        elapsed += effective
        if budget is not None and elapsed >= budget-1e-8:
            break
    return selected


def verify_movie(ffmpeg: str, output: Path, expected_duration: float, size, log_path: Path):
    result = run(
        [ffmpeg, "-hide_banner", "-nostdin", "-nostats", "-progress", "pipe:1",
         "-i", str(output), "-map", "0:v:0", "-f", "null", "-"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    log_path.write_text(result.stderr + "\n" + result.stdout, encoding="utf-8")
    if result.returncode:
        raise ValueError(f"Video decoding failed. See {log_path}")
    stream = next((line for line in result.stderr.splitlines() if "Video: h264" in line), "")
    frames = re.findall(r"^frame=(\d+)$", result.stdout, re.MULTILINE)
    if (not stream or "yuv420p" not in stream or f"{size[0]}x{size[1]}" not in stream
            or not frames or "25 fps" not in stream):
        raise ValueError(f"Unexpected video format. See {log_path}")
    actual_frames = int(frames[-1])
    duration = actual_frames / FPS
    if abs(duration-expected_duration) > 1/FPS + 1e-6:
        raise ValueError(f"Duration mismatch: expected {expected_duration}, decoded {duration}")
    return {"file": str(output), "codec": "h264", "pixel_format": "yuv420p",
            "width": size[0], "height": size[1], "fps": FPS,
            "frames": actual_frames, "duration_seconds": duration,
            "bytes": output.stat().st_size, "full_decode_verified": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--timeline", type=Path, default=WORK / "timeline.json")
    parser.add_argument("--frames", type=Path, default=WORK / "frames")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--size", choices=["1920x1080", "1280x720"], default="1920x1080")
    parser.add_argument("--sample", type=float, nargs="?", const=20, help="Maximum total seconds, titles included (default: 20).")
    parser.add_argument("--max-still", type=float, default=3.5, help="Maximum hold time of any single screenshot.")
    parser.add_argument("--intro-seconds", type=float, default=3)
    parser.add_argument("--outro-seconds", type=float, default=3)
    parser.add_argument("--caption", help="Optional caption override for every UI capture.")
    parser.add_argument("--chapter", help="Optional chapter override for every UI capture.")
    parser.add_argument("--preset", choices=["ultrafast", "superfast", "veryfast", "faster", "fast", "medium"], default="fast")
    parser.add_argument("--threads", type=int, default=4, help="Maximum x264 encoder threads.")
    parser.add_argument("--ffmpeg")
    parser.add_argument("--probe", action="store_true", help="Encode only a 2-second technical title, without reading UI frames.")
    args = parser.parse_args()
    if args.threads < 1 or args.threads > 32:
        parser.error("--threads must be between 1 and 32")
    if not math.isfinite(args.max_still) or args.max_still <= 0:
        parser.error("--max-still must be finite and positive")
    for label, value in [("intro-seconds", args.intro_seconds), ("outro-seconds", args.outro_seconds)]:
        if not math.isfinite(value) or value < 0:
            parser.error(f"--{label} must be finite and nonnegative")
    if args.sample is not None and (not math.isfinite(args.sample)
            or args.sample <= args.intro_seconds + args.outro_seconds):
        parser.error("--sample must be longer than the opening and closing cards combined")
    size = tuple(map(int, args.size.split("x")))
    ffmpeg = find_ffmpeg(args.ffmpeg)
    WORK.mkdir(parents=True, exist_ok=True)
    rendered = WORK / "rendered"
    rendered.mkdir(exist_ok=True)
    output = args.output or (WORK / "encoder-probe.mp4" if args.probe else ROOT / "artifacts" / (
        "HandsLab-demo-sample.mp4" if args.sample is not None else "HandsLab-demo.mp4"
    ))
    output = output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.suffix.lower() != ".mp4":
        parser.error("--output must end with .mp4")
    budget = None if args.sample is None else args.sample - args.intro_seconds - args.outro_seconds
    entries = [] if args.probe else load_timeline(args.timeline, args.frames, args.max_still, budget)
    segments = []
    if args.probe or args.intro_seconds > 0:
        intro = rendered / f"{'probe' if args.probe else 'opening'}-{args.size}.png"
        card(size, probe=args.probe).save(intro)
        segments.append((intro, 2.0 if args.probe else args.intro_seconds,
                         {"chapter": "Начало", "kind": "title"}))
    for index, entry in enumerate(entries):
        if args.caption is not None:
            entry["caption"] = args.caption
        if args.chapter is not None:
            entry["chapter"] = args.chapter
        digest = hashlib.sha256(entry["source"].read_bytes())
        digest.update(json.dumps([args.size, entry["chapter"], entry["caption"], "layout-v1"], ensure_ascii=False).encode())
        target = rendered / f"ui-{digest.hexdigest()[:24]}.png"
        if not target.exists():
            compose(entry["source"], entry["chapter"], entry["caption"], size).save(target)
        segments.append((target, entry["duration"], {
            "chapter": entry["chapter"], "caption": entry["caption"],
            "source_file": entry["file"], "kind": entry["kind"],
            "original_duration": entry["original_duration"],
        }))
        if (index+1) % 25 == 0:
            print(f"Prepared {index+1}/{len(entries)} UI captures", flush=True)
    if not args.probe and args.outro_seconds > 0:
        outro = rendered / f"closing-{args.size}.png"
        card(size, closing=True).save(outro)
        segments.append((outro, args.outro_seconds, {"chapter": "Завершение", "kind": "title"}))
    # Quantize cumulative time, preserving 0.25-second sequences without drift.
    exact_frames = 0.0
    total_frames = 0
    concat = ["ffconcat version 1.0"]
    manifest = []
    for path, duration, details in segments:
        exact_frames += duration * FPS
        count = max(1, round(exact_frames) - total_frames)
        start_seconds = total_frames / FPS
        total_frames += count
        escaped_path = path.resolve().as_posix().replace("'", "'\\''")
        concat.extend([f"file '{escaped_path}'", f"duration {count/FPS:.6f}"])
        manifest.append({"file": str(path), "frames": count, "duration": count/FPS,
                         "start_seconds": start_seconds, "end_seconds": total_frames/FPS,
                         **details})
    last_path = segments[-1][0].resolve().as_posix().replace("'", "'\\''")
    concat.append(f"file '{last_path}'")
    stem = re.sub(r"[^A-Za-z0-9_-]", "_", output.stem)
    concat_path = WORK / f"{stem}.ffconcat"
    concat_path.write_text("\n".join(concat)+"\n", encoding="utf-8")
    chapters = []
    for segment in manifest:
        if not chapters or chapters[-1]["title"] != segment["chapter"]:
            chapters.append({"title": segment["chapter"], "start_seconds": segment["start_seconds"],
                             "end_seconds": segment["end_seconds"]})
        else:
            chapters[-1]["end_seconds"] = segment["end_seconds"]
    metadata = [";FFMETADATA1", "title=HandsLab"]
    for chapter in chapters:
        title = chapter["title"].replace("\\", "\\\\").replace("\n", " ")
        for character in "=;#":
            title = title.replace(character, "\\" + character)
        metadata.extend(["[CHAPTER]", "TIMEBASE=1/1000",
                         f"START={round(chapter['start_seconds']*1000)}",
                         f"END={round(chapter['end_seconds']*1000)}", f"title={title}"])
    metadata_path = WORK / f"{stem}-chapters.ffmetadata"
    metadata_path.write_text("\n".join(metadata)+"\n", encoding="utf-8")
    (WORK / f"{stem}-manifest.json").write_text(json.dumps({
        "timeline": str(args.timeline), "max_still_seconds": args.max_still,
        "sample_seconds": args.sample, "segments": manifest, "chapters": chapters,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary = output.with_name(output.stem + ".partial.mp4")
    log_path = WORK / f"{stem}-encode.log"
    with log_path.open("w", encoding="utf-8") as log:
        result = run([
            ffmpeg, "-hide_banner", "-nostdin", "-y", "-f", "concat", "-safe", "0",
            "-i", str(concat_path), "-i", str(metadata_path), "-map", "0:v:0",
            "-map_metadata", "1", "-map_chapters", "1", "-an", "-r", str(FPS), "-frames:v", str(total_frames),
            "-c:v", "libx264", "-preset", args.preset, "-threads", str(args.threads),
            "-crf", "18", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", "-metadata", "title=HandsLab",
            "-metadata", "comment=" + ("Technical encoding probe" if args.probe
                                       else "Demonstration assembled from actual UI screenshots"),
            str(temporary),
        ], stdout=log, stderr=log)
    if result.returncode:
        raise ValueError(f"Encoding failed. See {log_path}")
    report = verify_movie(ffmpeg, temporary, total_frames/FPS, size, WORK / f"{stem}-verify.log")
    temporary.replace(output)
    report["file"] = str(output)
    report["chapters"] = chapters
    report_path = WORK / f"{stem}-report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, json.JSONDecodeError) as error:
        print(f"render-demo: {error}", file=sys.stderr)
        raise SystemExit(1)
