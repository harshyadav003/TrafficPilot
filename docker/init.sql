CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    stock INTEGER NOT NULL CHECK (stock >= 0),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO products (name, price, stock)
VALUES
    ('Keyboard', 1499.00, 50),
    ('Monitor', 12999.00, 25),
    ('Mouse', 799.00, 100),
    ('Headphones', 2499.00, 40),
    ('Laptop', 59999.00, 15),
    ('Webcam', 1999.00, 30),
    ('SSD', 4999.00, 60),
    ('USB Hub', 999.00, 75);