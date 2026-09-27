"""Bounded, structural file validation. This does not transcode media or its codecs."""
import mmap
import struct
import zlib
from pathlib import Path

MIME_LIMITS = {
    "image/jpeg": 10 * 1024 * 1024,
    "image/png": 10 * 1024 * 1024,
    "image/webp": 10 * 1024 * 1024,
    "video/mp4": 50 * 1024 * 1024,
    "video/webm": 50 * 1024 * 1024,
    "video/quicktime": 50 * 1024 * 1024,
}


def dimensions(width, height):
    return 0 < width <= 20000 and 0 < height <= 20000 and width * height <= 40_000_000


def png(data):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return False
    position, image_data, header = 8, False, False
    while position + 12 <= len(data):
        length = int.from_bytes(data[position:position + 4], "big")
        end = position + 12 + length
        if end > len(data):
            return False
        kind = data[position + 4:position + 8]
        payload = data[position + 8:end - 4]
        if zlib.crc32(kind + payload) & 0xffffffff != int.from_bytes(data[end - 4:end], "big"):
            return False
        if not header:
            if kind != b"IHDR" or length != 13:
                return False
            width, height, depth, color, compression, filtering, interlace = struct.unpack(">IIBBBBB", payload)
            if not dimensions(width, height) or compression != 0 or filtering != 0 or interlace not in (0, 1):
                return False
            if depth not in {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}.get(color, ()):
                return False
            header = True
        elif kind == b"IHDR":
            return False
        if kind == b"IDAT":
            image_data = image_data or length > 0
        if kind == b"IEND":
            return image_data and length == 0 and end == len(data)
        position = end
    return False


def jpeg(data):
    if data[:2] != b"\xff\xd8" or data[-2:] != b"\xff\xd9":
        return False
    position, header = 2, False
    while position + 4 <= len(data):
        if data[position] != 255:
            return False
        while position < len(data) and data[position] == 255:
            position += 1
        if position >= len(data):
            return False
        marker = data[position]
        position += 1
        if marker in (0, 0xd8, 0xd9) or 0xd0 <= marker <= 0xd7:
            return False
        length = int.from_bytes(data[position:position + 2], "big")
        end = position + length
        if length < 2 or end > len(data) - 2:
            return False
        if marker in (0xc0, 0xc1, 0xc2):
            if length < 8 or not dimensions(int.from_bytes(data[position + 5:position + 7], "big"),
                                          int.from_bytes(data[position + 3:position + 5], "big")):
                return False
            header = True
        if marker == 0xda:
            return header and length >= 6 and end < len(data) - 2
        position = end
    return False


def webp(data):
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or int.from_bytes(data[4:8], "little") + 8 != len(data):
        return False
    position, found = 12, False
    while position + 8 <= len(data):
        kind = data[position:position + 4]
        length = int.from_bytes(data[position + 4:position + 8], "little")
        start, end = position + 8, position + 8 + length
        if end > len(data):
            return False
        if kind == b"VP8 ":
            if length < 10 or data[start + 3:start + 6] != b"\x9d\x01\x2a":
                return False
            if not dimensions(int.from_bytes(data[start + 6:start + 8], "little") & 0x3fff,
                              int.from_bytes(data[start + 8:start + 10], "little") & 0x3fff):
                return False
            found = True
        elif kind == b"VP8L":
            if length < 5 or data[start] != 0x2f:
                return False
            bits = int.from_bytes(data[start + 1:start + 5], "little")
            if not dimensions((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1):
                return False
            found = True
        elif kind == b"VP8X":
            if length != 10 or not dimensions(int.from_bytes(data[start + 4:start + 7], "little") + 1,
                                              int.from_bytes(data[start + 7:start + 10], "little") + 1):
                return False
        elif kind == b"ANMF":
            # Animated WebP embeds frame data in ANMF chunks.
            if length < 24 or data[start + 16:start + 20] not in (b"VP8 ", b"VP8L", b"ALPH"):
                return False
            found = True
        position = end + (length & 1)
    return found and position == len(data)


def boxes(data, start=0, end=None):
    end = len(data) if end is None else end
    count = 0
    while start + 8 <= end:
        count += 1
        if count > 10000:
            raise ValueError("too many container boxes")
        size = int.from_bytes(data[start:start + 4], "big")
        kind, header = data[start + 4:start + 8], 8
        if size == 1:
            if start + 16 > end:
                raise ValueError("box header")
            size, header = int.from_bytes(data[start + 8:start + 16], "big"), 16
        elif size == 0:
            size = end - start
        if size < header or start + size > end:
            raise ValueError("box length")
        yield kind, start + header, start + size
        start += size
    if start != end:
        raise ValueError("trailing data")


def mp4(data, quicktime=False):
    entries = list(boxes(data))
    if not entries or entries[0][0] != b"ftyp":
        return False
    _, start, end = entries[0]
    if end - start < 8 or (end - start) % 4:
        return False
    brands = {data[start:end][:4], *(data[pos:pos + 4] for pos in range(start + 8, end, 4))}
    if quicktime:
        if b"qt  " not in brands:
            return False
    elif not brands.intersection({b"isom", b"iso2", b"iso4", b"iso5", b"iso6", b"mp41", b"mp42", b"avc1", b"M4V ", b"dash"}):
        return False
    has_data = any(kind == b"mdat" and end > start for kind, start, end in entries)
    video_track = False
    for kind, start, end in entries:
        if kind != b"moov":
            continue
        for child, begin, finish in boxes(data, start, end):
            if child != b"trak":
                continue
            for track_kind, track_start, track_end in boxes(data, begin, finish):
                if track_kind == b"mdia":
                    video_track |= any(k == b"hdlr" and e - s >= 12 and data[s + 8:s + 12] == b"vide"
                                       for k, s, e in boxes(data, track_start, track_end))
    return has_data and video_track


def vint(data, position, *, identifier=False):
    first = data[position]
    if first == 0:
        raise ValueError("EBML size")
    length = 9 - first.bit_length()
    if length > (4 if identifier else 8) or position + length > len(data):
        raise ValueError("EBML header")
    value = int.from_bytes(data[position:position + length], "big")
    if not identifier:
        value &= (1 << (7 * length)) - 1
        if value == (1 << (7 * length)) - 1:
            value = None
    return value, position + length


def elements(data, start, end):
    count = 0
    while start < end:
        count += 1
        if count > 10000:
            raise ValueError("too many EBML elements")
        kind, position = vint(data, start, identifier=True)
        length, position = vint(data, position)
        finish = end if length is None else position + length
        if finish > end or finish <= start:
            raise ValueError("EBML element")
        yield kind, position, finish
        start = finish


def webm(data):
    entries = list(elements(data, 0, len(data)))
    if len(entries) < 2 or entries[0][0] != 0x1a45dfa3:
        return False
    _, start, end = entries[0]
    if not any(kind == 0x4282 and data[start:end] == b"webm" for kind, start, end in elements(data, start, end)):
        return False
    video_track, cluster = False, False
    for kind, start, end in entries[1:]:
        if kind != 0x18538067:
            continue
        for child, begin, finish in elements(data, start, end):
            if child == 0x1f43b675:
                cluster |= any(k in (0xa3, 0xa0) and e > s for k, s, e in elements(data, begin, finish))
            if child == 0x1654ae6b:
                for track, track_start, track_end in elements(data, begin, finish):
                    if track != 0xae:
                        continue
                    fields = {k: data[s:e] for k, s, e in elements(data, track_start, track_end)}
                    video_track |= fields.get(0x83) == b"\x01" and fields.get(0x86) in (b"V_VP8", b"V_VP9", b"V_AV1")
    return video_track and cluster


def valid_media(path: Path, mime_type: str):
    if path.stat().st_size == 0:
        return False
    validators = {"image/png": png, "image/jpeg": jpeg, "image/webp": webp,
                  "video/mp4": mp4, "video/quicktime": lambda data: mp4(data, quicktime=True), "video/webm": webm}
    try:
        with path.open("rb") as stream, mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ) as data:
            return validators[mime_type](data)
    except (ValueError, IndexError, struct.error, OverflowError):
        return False
