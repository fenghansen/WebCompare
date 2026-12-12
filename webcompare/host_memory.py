"""读取系统当前可供应用使用的物理内存。"""
from __future__ import annotations

import ctypes
import sys
from pathlib import Path


MEMORY_RESERVE_BYTES = 512 * 1024**2
LARGE_IMAGE_ADDRESS_SPACE_BYTES = 2560 * 1024**2


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_uint32),
        ("dwMemoryLoad", ctypes.c_uint32),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]


def _linux_cgroup_memory_limit(
    membership: Path = Path("/proc/self/cgroup"), mounts: Path = Path("/sys/fs/cgroup")
) -> int | None:
    """Take the tightest memory cap from the process's group and its ancestors."""
    try:
        entries = membership.read_text(encoding="ascii").splitlines()
    except (OSError, ValueError):
        return None
    limits = []
    for entry in entries:
        fields = entry.split(":", 2)
        if len(fields) != 3:
            continue
        _, controllers, relative = fields
        components = Path(relative.lstrip("/")).parts
        if not controllers:
            root, names = mounts, ("memory.max", "memory.high")
        elif "memory" in controllers.split(","):
            root, names = mounts / "memory", ("memory.limit_in_bytes",)
        else:
            continue
        current = root.joinpath(*components) if ".." not in components else root
        for group in (current, *current.parents):
            for name in names:
                try:
                    limit = int((group / name).read_text(encoding="ascii").strip())
                except (OSError, ValueError):
                    continue
                # cgroup v1 uses a near-int64 maximum as its unlimited sentinel.
                if 0 <= limit < 2**60:
                    limits.append(limit)
            if group == root:
                break
    return min(limits, default=None)


def memory_capacity_bytes() -> int | None:
    """Total physical memory, bounded by the Linux cgroup's configured limits."""
    try:
        if sys.platform == "linux":
            meminfo = Path("/proc/meminfo").read_text(encoding="ascii").splitlines()
            physical = next((int(line.split()[1]) * 1024 for line in meminfo if line.startswith("MemTotal:")), None)
            cgroup = _linux_cgroup_memory_limit()
            return min((value for value in (physical, cgroup) if value is not None), default=None)
        if sys.platform == "win32":
            status = _MemoryStatusEx()
            status.dwLength = ctypes.sizeof(status)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return status.ullTotalPhys
    except (AttributeError, OSError, ValueError):
        pass
    return None


def has_large_image_address_space() -> bool:
    try:
        import resource
    except ImportError:
        return False
    try:
        limit = resource.getrlimit(resource.RLIMIT_AS)[1]
    except (AttributeError, OSError, ValueError):
        return False
    return limit == resource.RLIM_INFINITY or limit >= LARGE_IMAGE_ADDRESS_SPACE_BYTES


def available_memory_bytes() -> int | None:
    try:
        if sys.platform == "linux":
            with Path("/proc/meminfo").open(encoding="ascii") as meminfo:
                for line in meminfo:
                    if line.startswith("MemAvailable:"):
                        _, value, unit = line.split()
                        kib = int(value)
                        return kib * 1024 if unit == "kB" and kib >= 0 else None
        elif sys.platform == "win32":
            status = _MemoryStatusEx(dwLength=ctypes.sizeof(_MemoryStatusEx))
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return status.ullAvailPhys
    except (AttributeError, OSError, ValueError):
        return None
    return None
