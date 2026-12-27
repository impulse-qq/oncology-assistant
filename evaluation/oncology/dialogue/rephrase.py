"""Generate two new retrieval prompts from each synthetic note, without titles."""
import argparse
import json
from pathlib import Path
from ablate import MODEL, run


INSTRUCTION = (
    "你是论文读者。你只朦胧记得自己疑惑过的一个细节，已经忘了题名和大部分术语。"
    "根据下面这条模拟手记，分别写一个中文和一个英文的口语搜索问题，目的是找回那篇论文。"
    "两问要保留手记的一处能辨认的特定细节，尽量用别的说法，不能杜撰、代为回答或补上文献名称。"
    "中文尽可能少用手记中连续重复的词，约15到35个字。英文约8到20个词。"
    "只输出一个JSON对象，两个字符串键是zh和en。不添加其他文字。"
)
NOTES = json.loads(Path(__file__).with_name("narrow.json").read_text())


def tasks():
    assert len(NOTES) == 31
    for i, (_, _, _, memo, _) in enumerate(NOTES, 1):
        yield f"N{i:02}", dict(
            model=MODEL, stream=False, temperature=0, seed=7, max_tokens=180,
            messages=[dict(role="system", content=INSTRUCTION), dict(role="user", content=memo)]
        )


def collect(directory, destination):
    result = []
    for key, _ in tasks():
        entry = json.loads((directory / f"{key}.json").read_text())
        assert entry["id"] == key and entry["status"] == "stop"
        value = entry["response"].strip()
        query = json.loads(value.removeprefix("```json").removesuffix("```"))
        assert set(query) == {"zh", "en"} and all(isinstance(q, str) and q.strip() for q in query.values())
        result.append(dict(id=key, request=entry["sha256"], **query))
    with destination.open("x", encoding="utf-8") as f:
        json.dump(result, f, indent=2, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--dry", action="store_true")
    parser.add_argument("--save", type=Path)
    args = parser.parse_args()
    run(args.directory, args.dry, tasks())
    if args.save:
        collect(args.directory, args.save)
