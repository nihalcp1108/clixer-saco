import Product from '../models/Product.js';
import { uploadImage, deleteImage } from '../middleware/upload.js';

// Helper to normalize availableSizes from array or JSON string
const parseSizes = (sizes) => {
  if (!sizes) return [];
  if (Array.isArray(sizes)) return sizes.filter(s => typeof s === 'string' && s.trim());
  if (typeof sizes === 'string') {
    try {
      const parsed = JSON.parse(sizes);
      if (Array.isArray(parsed)) return parsed.filter(s => typeof s === 'string' && s.trim());
    } catch {
      return sizes.split(',').map(s => s.trim()).filter(Boolean);
    }
  }
  return [];
};

const parsePriceValue = (raw) => {
  if (raw === undefined || raw === null) return { provided: false, value: null };
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { provided: true, value: raw } : { provided: true, error: 'Price must be a valid number.' };
  }
  const str = String(raw).trim();
  if (!str) return { provided: true, value: null };
  const cleaned = str.replace(/[₹,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { provided: true, value: null, nonNumericText: str };
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? { provided: true, value: num } : { provided: true, error: 'Price must be a valid number.' };
};

const parseAndValidatePricing = ({ price, originalPrice, startingPrice }, { requirePrice = false } = {}) => {
  const parsedPrice = parsePriceValue(price !== undefined ? price : startingPrice);
  if (parsedPrice.error) {
    return { error: parsedPrice.error };
  }

  if (requirePrice && (parsedPrice.value === null || parsedPrice.nonNumericText)) {
    return { error: 'Product selling price is required and must be a valid number.' };
  }

  if (parsedPrice.value !== null && parsedPrice.value < 0) {
    return { error: 'Product selling price cannot be negative.' };
  }

  const parsedOriginal = parsePriceValue(originalPrice);
  if (parsedOriginal.error || parsedOriginal.nonNumericText) {
    return { error: 'Original price must be a valid number.' };
  }

  if (parsedOriginal.value !== null && parsedOriginal.value < 0) {
    return { error: 'Original price cannot be negative.' };
  }

  if (parsedOriginal.value !== null && parsedPrice.value !== null && parsedOriginal.value < parsedPrice.value) {
    return { error: 'Original price must be greater than or equal to selling price.' };
  }

  const sellingPrice = parsedPrice.value;
  const origPrice = parsedOriginal.value;
  const discountPercentage =
    sellingPrice !== null && origPrice !== null && origPrice > sellingPrice && origPrice > 0
      ? Math.round(((origPrice - sellingPrice) / origPrice) * 100)
      : 0;

  let formattedStartingPrice;
  if (sellingPrice !== null) {
    formattedStartingPrice = `₹${sellingPrice.toLocaleString('en-IN')}`;
  } else if (parsedPrice.nonNumericText) {
    formattedStartingPrice = parsedPrice.nonNumericText;
  } else if (parsedPrice.provided) {
    formattedStartingPrice = '';
  }

  return {
    priceProvided: parsedPrice.provided,
    originalProvided: parsedOriginal.provided,
    price: sellingPrice,
    originalPrice: origPrice,
    discountPercentage,
    startingPrice: formattedStartingPrice
  };
};

const findProductByIdentifier = async (id) => {
  let product = null;
  if (id.match(/^[0-9a-fA-F]{24}$/)) {
    product = await Product.findById(id);
  }
  if (!product) {
    product = await Product.findOne({
      $or: [{ customId: id }, { model: id }, { code: id }]
    });
  }
  return product;
};

/**
 * Public: Get all products catalogue
 */
export const getProducts = async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      products
    });
  } catch (error) {
    console.error('Error fetching products:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch products catalogue.'
    });
  }
};

/**
 * Public/Protected: Get single product by ID or customId/model
 */
export const getProductById = async (req, res) => {
  try {
    const { id } = req.params;
    let product = null;

    if (id.match(/^[0-9a-fA-F]{24}$/)) {
      product = await Product.findById(id);
    }

    if (!product) {
      product = await Product.findOne({
        $or: [
          { customId: id },
          { model: id },
          { code: id }
        ]
      });
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.'
      });
    }

    return res.status(200).json({
      success: true,
      product
    });
  } catch (error) {
    console.error('Error fetching product by id:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch product.'
    });
  }
};

/**
 * Protected: Create a new product
 */
export const createProduct = async (req, res) => {
  try {
    const {
      name,
      model,
      code,
      category,
      categoryLabel,
      material,
      variant,
      series,
      startingPrice,
      price,
      originalPrice,
      availableSizes,
      image: bodyImageUrl
    } = req.body;

    // 1. Validation
    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Product name is required.'
      });
    }

    const cleanModel = (model || code || '').trim();
    if (!cleanModel) {
      return res.status(400).json({
        success: false,
        message: 'Product model is required.'
      });
    }

    // 2. Handle image upload or image URL
    let imageUrl = bodyImageUrl?.trim();
    let imagePublicId = null;

    if (req.file) {
      const uploadResult = await uploadImage(req.file);
      if (uploadResult) {
        imageUrl = uploadResult.url;
        imagePublicId = uploadResult.publicId;
      }
    }

    if (!imageUrl) {
      return res.status(400).json({
        success: false,
        message: 'Product image is required.'
      });
    }

    // 3. Process available sizes & pricing
    const parsedSizes = parseSizes(availableSizes);
    const pricing = parseAndValidatePricing({ price, originalPrice, startingPrice });
    if (pricing.error) {
      return res.status(400).json({
        success: false,
        message: pricing.error
      });
    }

    // 4. Create in MongoDB
    const newProduct = new Product({
      name: name.trim(),
      model: cleanModel,
      code: cleanModel,
      image: imageUrl,
      imagePublicId,
      availableSizes: parsedSizes,
      sizes: parsedSizes,
      category: category?.trim() || 'channel-drainers',
      categoryLabel: categoryLabel?.trim() || (category === 'channel-drainers' ? 'Channel Drainer' : 'Square Drainer'),
      material: material?.trim() || 'AISI 304 Stainless Steel',
      variant: variant?.trim(),
      series: series?.trim() || cleanModel,
      price: pricing.price,
      originalPrice: pricing.originalPrice,
      discountPercentage: pricing.discountPercentage,
      startingPrice: pricing.startingPrice !== undefined ? pricing.startingPrice : ''
    });

    const savedProduct = await newProduct.save();

    return res.status(201).json({
      success: true,
      message: 'Product created successfully',
      product: savedProduct
    });
  } catch (error) {
    console.error('Error creating product:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to create product. Please try again.'
    });
  }
};

/**
 * Protected: Update an existing product
 */
export const updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      model,
      code,
      category,
      categoryLabel,
      material,
      variant,
      series,
      startingPrice,
      price,
      originalPrice,
      availableSizes,
      image: bodyImageUrl
    } = req.body;

    let product = null;
    if (id.match(/^[0-9a-fA-F]{24}$/)) {
      product = await Product.findById(id);
    }
    if (!product) {
      product = await Product.findOne({
        $or: [{ customId: id }, { model: id }, { code: id }]
      });
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found for updating.'
      });
    }

    // 1. Update basic fields if provided
    if (name && name.trim()) product.name = name.trim();
    if (model || code) {
      const cleanModel = (model || code).trim();
      product.model = cleanModel;
      product.code = cleanModel;
    }
    if (category) product.category = category.trim();
    if (categoryLabel) product.categoryLabel = categoryLabel.trim();
    if (material) product.material = material.trim();
    if (variant !== undefined) product.variant = variant ? variant.trim() : '';
    if (series !== undefined) product.series = series ? series.trim() : '';

    if (price !== undefined || originalPrice !== undefined || startingPrice !== undefined) {
      const pricing = parseAndValidatePricing({
        price: price !== undefined ? price : (startingPrice !== undefined ? startingPrice : product.price),
        originalPrice: originalPrice !== undefined ? originalPrice : product.originalPrice,
        startingPrice
      });
      if (pricing.error) {
        return res.status(400).json({
          success: false,
          message: pricing.error
        });
      }
      if (pricing.priceProvided) {
        product.price = pricing.price;
        if (pricing.startingPrice !== undefined) {
          product.startingPrice = pricing.startingPrice;
        }
      }
      if (pricing.originalProvided) {
        product.originalPrice = pricing.originalPrice;
      }
      product.discountPercentage = pricing.discountPercentage;
    }

    // 2. Handle image replacement
    if (req.file) {
      const uploadResult = await uploadImage(req.file);
      if (uploadResult) {
        // Clean up old image if different
        await deleteImage(product.imagePublicId, product.image);
        product.image = uploadResult.url;
        product.imagePublicId = uploadResult.publicId;
      }
    } else if (bodyImageUrl && bodyImageUrl.trim() && bodyImageUrl !== product.image) {
      product.image = bodyImageUrl.trim();
    }

    // 3. Handle available sizes
    if (availableSizes !== undefined) {
      const parsedSizes = parseSizes(availableSizes);
      product.availableSizes = parsedSizes;
      product.sizes = parsedSizes;
    }

    const updatedProduct = await product.save();

    return res.status(200).json({
      success: true,
      message: 'Product updated successfully',
      product: updatedProduct
    });
  } catch (error) {
    console.error('Error updating product:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update product.'
    });
  }
};

/**
 * Protected: Update product pricing (selling price, optional original price, calculated discount)
 * PATCH /api/products/:id/price
 */
export const updateProductPrice = async (req, res) => {
  try {
    const { id } = req.params;
    const { price, originalPrice } = req.body;

    const product = await findProductByIdentifier(id);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found for price update.'
      });
    }

    const pricing = parseAndValidatePricing(
      { price, originalPrice },
      { requirePrice: true }
    );

    if (pricing.error) {
      return res.status(400).json({
        success: false,
        message: pricing.error
      });
    }

    product.price = pricing.price;
    product.originalPrice = pricing.originalPrice;
    product.discountPercentage = pricing.discountPercentage;
    product.startingPrice = pricing.startingPrice;

    const updatedProduct = await product.save();

    return res.status(200).json({
      success: true,
      message: 'Product price updated successfully',
      product: updatedProduct
    });
  } catch (error) {
    console.error('Error updating product price:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update product price.'
    });
  }
};

/**
 * Protected: Delete a product
 */
export const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;

    let product = null;
    if (id.match(/^[0-9a-fA-F]{24}$/)) {
      product = await Product.findById(id);
    }
    if (!product) {
      product = await Product.findOne({
        $or: [{ customId: id }, { model: id }, { code: id }]
      });
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found for deletion.'
      });
    }

    // Clean up image if hosted
    await deleteImage(product.imagePublicId, product.image);

    await Product.deleteOne({ _id: product._id });

    return res.status(200).json({
      success: true,
      message: 'Product deleted successfully',
      deletedId: id
    });
  } catch (error) {
    console.error('Error deleting product:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete product.'
    });
  }
};
