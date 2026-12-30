export default function NotFound() {
  return (
    <main className="wrap intro">
      <h1>Page not found</h1>
      <p><a href={import.meta.env.BASE_URL}>Go to the Braille reader</a></p>
    </main>
  );
}
