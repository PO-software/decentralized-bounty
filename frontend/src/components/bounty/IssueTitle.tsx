import { useIssue } from "../../hooks/useIssue";
import { issueLabel } from "../../lib/issueUrl";

/** The issue's title from GitHub; "owner/repo#n" while loading or if GitHub can't be reached. */
export function IssueTitle({ url }: { url: string }) {
  const { ref, check } = useIssue(url);
  if (check && "title" in check) return <>{check.title}</>;
  return <>{ref ? issueLabel(ref) : url}</>;
}
