/** Home page: what the Booking Exchange (Host Connect) is, in four steps and one example. Preview only for now. */
export default function BookingExchange() {
  const steps = [
    { n: "1", title: "Post the booking you can't take", text: "Double booked, overbooked or the home's out of action? Add the dates, guests and anything they need." },
    { n: "2", title: "Hosts nearby offer a home", text: "Other TrustiHost hosts with space send an offer: their home, photos and price." },
    { n: "3", title: "Your guest picks and confirms", text: "You choose the best offer and your guest confirms the new stay in one tap." },
    { n: "4", title: "You earn a referral fee", text: "You set the fee, up to 20%. It's paid after the guest checks out." },
  ];
  return (
    <section className="ed-sec bx" id="booking-exchange" aria-labelledby="bx-h">
      <div className="ed-wrap">
        <div className="bx-head">
          <span className="bx-new">New</span>
          <h2 id="bx-h">Booking Exchange</h2>
          <p className="ed-lede">Can&apos;t take a booking? Pass it to a trusted host nearby, keep your guest happy, and earn from it.</p>
        </div>

        <div className="bx-grid">
          <ol className="bx-steps">
            {steps.map((s) => (
              <li key={s.n}><span className="bx-n" aria-hidden="true">{s.n}</span><div><b>{s.title}</b><span>{s.text}</span></div></li>
            ))}
          </ol>

          <figure className="bx-card" aria-label="Example: a booking passed to another host">
            <div className="bx-card-top"><span className="bx-pill amber">Taking offers</span><small>Double booked across listings</small></div>
            <b className="bx-stay">Fri 13 – Sun 15 Feb · 2 nights</b>
            <small className="bx-muted">4 guests · Central London · Needs parking</small>
            <ul className="bx-offers">
              <li><span><b>2-bed apartment, Shoreditch</b><small>★ 4.9 host · 0.8 miles</small></span><em>£360</em></li>
              <li className="best"><span><b>3-bed house, Islington</b><small>★ 4.8 host · 1.2 miles · Parking</small></span><em>£395</em></li>
              <li><span><b>2-bed flat, Hackney</b><small>★ 4.7 host · 2.1 miles</small></span><em>£340</em></li>
            </ul>
            <div className="bx-earn"><span>Your referral fee (10%)</span><b>£39.50</b></div>
          </figure>
        </div>

        <ul className="bx-trust">
          <li>🔒 Phone numbers and emails stay hidden, so nobody takes it off the platform</li>
          <li>⭐ Every host is rated by the hosts they&apos;ve worked with</li>
          <li>🤝 Same standard of home or better, at the price quoted</li>
        </ul>
      </div>
    </section>
  );
}
