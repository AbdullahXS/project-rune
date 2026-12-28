"""Writes Real-ESRGAN's small general model as ONNX, from the authors' own weights:

  python -I scripts/models/realesr-to-onnx.py realesr-general-x4v3.pth realesr-general-x4v3.onnx

Weights: https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.2.5.0 (BSD-3-Clause).
The .pth file is a pickle, which can run code when it is opened. So its hash is checked first, and
only the three names that a list of numbers needs may be looked up. Needs no other package; the
result is the same, byte for byte, every time.
"""

import collections
import hashlib
import io
import pickle
import struct
import sys
import zipfile

SOURCE = "8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292"


def read(path):
    raw = open(path, "rb").read()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != SOURCE:
        sys.exit(f"Not the expected file: {digest}")
    archive = zipfile.ZipFile(io.BytesIO(raw))
    root = next(n for n in archive.namelist() if n.endswith("/data.pkl"))[: -len("data.pkl")]

    def tensor(storage, offset, size, stride, *_):
        count = 1
        for step, n in zip(reversed(stride), reversed(size)):
            assert step == count
            count *= n
        return list(size), storage[offset * 4 : (offset + count) * 4]

    class Reader(pickle.Unpickler):
        def find_class(self, module, name):
            allowed = {
                ("collections", "OrderedDict"): collections.OrderedDict,
                ("torch._utils", "_rebuild_tensor_v2"): tensor,
                ("torch", "FloatStorage"): "float",
            }
            if (module, name) not in allowed:
                raise pickle.UnpicklingError(f"{module}.{name} is not allowed")
            return allowed[module, name]

        def persistent_load(self, pid):
            assert pid[0] == "storage" and pid[1] == "float"
            return archive.read(f"{root}data/{int(pid[2])}")

    return Reader(io.BytesIO(archive.read(root + "data.pkl"))).load()["params"]


def varint(n):
    out = b""
    while True:
        out += bytes([n & 127 | (128 if n > 127 else 0)])
        n >>= 7
        if not n:
            return out


def number(field, n):
    return varint(field << 3) + varint(n)


def data(field, value):
    value = value.encode() if isinstance(value, str) else value
    return varint(field << 3 | 2) + varint(len(value)) + value


def attribute(name, value):
    if isinstance(value, int):
        body = number(3, value) + number(20, 2)
    elif isinstance(value, str):
        body = data(4, value) + number(20, 3)
    else:
        body = b"".join(number(8, v) for v in value) + number(20, 7)
    return data(5, data(1, name) + body)


def node(kind, inputs, output, **attributes):
    body = b"".join(data(1, i) for i in inputs) + data(2, output) + data(3, output) + data(4, kind)
    return data(1, body + b"".join(attribute(k, v) for k, v in attributes.items()))


def constant(name, size, raw):
    return data(5, b"".join(number(1, n) for n in size) + number(2, 1) + data(8, name) + data(9, raw))


def port(field, name, names):
    dims = b"".join(data(1, number(1, n) if isinstance(n, int) else data(2, n)) for n in names)
    return data(field, data(1, name) + data(2, data(1, number(1, 1) + data(2, dims))))


def main(source, target):
    weights = read(source)
    nodes, constants = [], []
    last = "input"
    count = max(int(k.split(".")[1]) for k in weights) + 1
    for i in range(count):
        size, raw = weights[f"body.{i}.weight"]
        if len(size) == 4:
            constants.append(constant(f"w{i}", size, raw))
            constants.append(constant(f"b{i}", *weights[f"body.{i}.bias"]))
            nodes.append(node("Conv", [last, f"w{i}", f"b{i}"], f"x{i}", kernel_shape=[3, 3], pads=[1, 1, 1, 1]))
        else:
            constants.append(constant(f"w{i}", [size[0], 1, 1], raw))
            nodes.append(node("PRelu", [last, f"w{i}"], f"x{i}"))
        last = f"x{i}"
    nodes.append(node("DepthToSpace", [last], "detail", blocksize=4, mode="CRD"))
    constants.append(constant("scales", [4], struct.pack("<4f", 1, 1, 4, 4)))
    nodes.append(
        node("Resize", ["input", "", "scales"], "plain", mode="nearest", nearest_mode="floor", coordinate_transformation_mode="asymmetric")
    )
    nodes.append(node("Add", ["detail", "plain"], "output"))
    graph = (
        b"".join(nodes)
        + data(2, "realesr-general-x4v3")
        + b"".join(constants)
        + port(11, "input", [1, 3, "height", "width"])
        + port(12, "output", [1, 3, "height4", "width4"])
    )
    model = number(1, 8) + data(2, "rune") + data(7, graph) + data(8, data(1, "") + number(2, 13))
    open(target, "wb").write(model)
    print(len(model), hashlib.sha256(model).hexdigest())


main(*sys.argv[1:])
