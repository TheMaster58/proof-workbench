import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page narrow">
      <h1>Not found</h1>
      <p>There is nothing here, or it is a private project you are not a member of. If someone sent you this link, sign in first.</p>
      <p>
        <Link href="/signin">Sign in</Link> · <Link href="/">Home</Link>
      </p>
    </div>
  );
}
