const container = document.getElementById("concert-list");
fetch("concerts.json").then(response => response.json())
.then(concerts => {
    console.log("Loaded concerts:", concerts);
    concerts.forEach(concert => {
    const card = document.createElement("div");
    card.classList.add("concert-card");
    card.innerHTML = `
        <h3>${concert.date}</h3>
        <p><strong>City:</strong> ${concert.city}</p>
        <p><strong>Venue:</strong> ${concert.venue}</p>
        <a href="${concert.tickets}" target="_blank">Get Tickets</a>
    `;
    container.appendChild(card);
    });
});

fetch("merch.json").then(response => response.json()).then(merchandise => {
    const container = document.getElementById("merch-list");
    merchandise.forEach(item => {
        const card = document.createElement("div");
        card.classList.add("merch-card");
        card.innerHTML = `
            <img src="${item.image}" alt="${item.name}">
            <h3>${item.name}</h3>
            <p>${item.description}</p>
            <p><strong>Price:</strong> ${item.price}</p>
            <a href="${item.order_link}" target="_blank">Order Now</a>
        `;
        container.appendChild(card);
    });
});
