import { useState } from "react";
import { Check, Copy, Mail, Share2 } from "lucide-react";
import { currentCampaign } from "../../lib/site/count";
import { laptopLink } from "../../lib/site/handoff";

const TITLE = "Clipbench video editor";

/** Gets the editor's link from a phone to a computer: the phone's own share sheet, a copy, or an email to yourself. */
export default function SendToLaptop() {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const copy = async () => {
    const link = laptopLink(currentCampaign());
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setFailed(link); // some in-app browsers block copying: show the link to copy by hand
    }
  };
  const share = async () => {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: TITLE, url: laptopLink(currentCampaign()) });
    } catch (e) {
      if ((e as Error).name !== "AbortError") await copy();
    }
  };
  const email = () => {
    location.href = `mailto:?subject=${encodeURIComponent(TITLE)}&body=${encodeURIComponent(`Open this on a computer:\n${laptopLink(currentCampaign())}`)}`;
  };

  return (
    <div className="w-full">
      <button type="button" onClick={() => void share()} className="btn btn-primary min-h-12 w-full px-5">
        <Share2 className="h-4 w-4" aria-hidden /> Send the link to my computer
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void copy()} className="btn min-h-12">
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? "Copied" : "Copy link"}
        </button>
        <button type="button" onClick={email} className="btn min-h-12">
          <Mail className="h-4 w-4" aria-hidden /> Email it
        </button>
      </div>
      <p className="sr-only" role="status">{copied ? "Link copied" : ""}</p>
      {failed && <p className="mt-2 text-body-sm break-all select-all">{failed}</p>}
    </div>
  );
}
