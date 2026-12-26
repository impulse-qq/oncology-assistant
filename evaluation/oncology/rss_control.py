"""Replay an authorized PubMed RSS snapshot through SAG-Wiki's pinned feed reader.

The isolated Rust build uses the checkout's parser, HTML-to-Markdown function,
and RSS item mapping. It skips transport, accounts, scheduling and vault writes.
The feed URL and text remain outside public observations.
"""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil


SOURCE_SHA256 = "c95d42ab3a946f69b864cbc09dd26cd7cb4838eaf8b9ead62bed9917f614cab4"
CARGO = """[package]
name="rss-check"
version="0.0.0"
edition="2021"
publish=false

[dependencies]
feed-rs="=2.4.0"
scraper="=0.24.0"
url="=2.5.8"
serde_json="=1.0.154"
sha2="=0.10.9"
"""
RUST = r"""
use sha2::{Sha256,Digest};
fn digest(data:&[u8]) -> String { format!("{:x}",Sha256::digest(data)) }
mod parser {
    use url::Url;
    /* RENDER */
    pub struct Connection { pub address:String }
    pub struct Reader { pub connection:Connection }
    #[allow(dead_code)]
    pub struct Item { pub title:String,pub id:String,pub link:String,
        pub version:String,pub folders:Vec<String>,pub kind:String,pub inline:Option<String> }
    impl Reader {
        pub fn items(&self,raw:Vec<u8>) -> Vec<Item> {
            let url=Url::parse(&self.connection.address).unwrap();
            let feed=/* PARSE */.unwrap();
            /* PROJECT */
        }
    }
}
fn main() {
    let mut args=std::env::args().skip(1);
    let xml=std::fs::read(args.next().unwrap()).unwrap();
    let address=std::fs::read_to_string(args.next().unwrap()).unwrap().trim().to_owned();
    assert!(xml.len() < 12*1024*1024);
    let reader=parser::Reader { connection:parser::Connection { address }};
    let kept:Vec<_>=reader.items(xml).into_iter().map(|item|
        serde_json::json!({"id":item.id,"link":item.link,"version":item.version,
          "body_chars":item.inline.as_deref().unwrap_or_default().chars().count()})
    ).collect();
    println!("{}",serde_json::to_string(&kept).unwrap());
}
"""


def prepare(checkout, out):
    root = checkout / "core"
    path = root / "src/online_import/remote.rs"
    if sha256(path.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Expected SAG-Wiki 5fdc636 RSS reader")
    src = path.read_text()
    render = src[src.index("fn feed_markdown("):src.index("fn title_notion(")]
    parser = src[src.index("feed_rs::parser::Builder::new()"):].split('.context("无法读取 RSS', 1)[0].strip()
    items = src[src.index("Ok(feed\n                    .entries"):].split("Platform::Yuque =>", 1)[0]
    project = items[3:items.index(".collect()") + len(".collect()")]
    if "feed_markdown(" not in project or "Some(Item" not in project:
        raise ValueError("Unexpected RSS code path")
    rust = RUST.replace("/* RENDER */", render).replace("/* PARSE */", parser)
    (out / "src").mkdir(parents=True, exist_ok=True)
    (out / "src/main.rs").write_text(rust.replace("/* PROJECT */", project))
    (out / "Cargo.toml").write_text(CARGO)
    shutil.copy(root / "Cargo.lock", out / "Cargo.lock")


def report(inputs, dest):
    result = {}
    for path in inputs:
        rows = json.loads(path.read_text())
        ids = []
        for row in rows:
            found = re.match(r"https?://pubmed\.ncbi\.nlm\.nih\.gov/(\d+)(?:/|$|[?])", row["link"])
            if not found or not row["body_chars"]:
                raise ValueError("Missing PubMed article or feed body")
            ids.append(found[1])
        if not rows:
            raise ValueError("Empty RSS response")
        result[path.stem] = {"ids": ids, "unique_keys": len({r["id"] for r in rows}),
                             "body_available": sum(r["body_chars"] > 0 for r in rows)}
    dest.write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--checkout", type=Path)
    group.add_argument("--responses", type=Path, nargs="+")
    args = parser.parse_args()
    if args.checkout:
        prepare(args.checkout, args.output)
    else:
        report(args.responses, args.output)
